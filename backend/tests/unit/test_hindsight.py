from unittest.mock import AsyncMock, patch

import fakeredis.aioredis
import pytest

from app.hindsight.service import HindsightService, HindsightUnavailableError
from app.hindsight.staging import StagingBuffer
from app.hindsight.types import (
    Network,
    Provenance,
    TemporalBounds,
    compute_epistemic_weight,
    parse_recall_result,
    uncertainty_band,
)


@pytest.fixture
def fake_redis():
    return fakeredis.aioredis.FakeRedis(decode_responses=True)


@pytest.fixture
def patch_redis(fake_redis):
    with patch("app.hindsight.staging.get_redis", lambda: fake_redis):
        yield fake_redis


def test_parse_recall_result_normalizes_fields() -> None:
    raw = {
        "text": "Team underestimated API tasks",
        "metadata": {"network": "opinion", "confidence": 0.87},
    }
    parsed = parse_recall_result(raw)
    assert parsed["text"] == "Team underestimated API tasks"
    assert parsed["network"] == "opinion"
    assert parsed["confidence"] == pytest.approx(0.87)


def test_compute_epistemic_weight_prefers_world() -> None:
    world = compute_epistemic_weight({"network": "world", "confidence": 0.9})
    opinion = compute_epistemic_weight({"network": "opinion", "confidence": 0.9})
    assert world > opinion


def test_uncertainty_band() -> None:
    assert uncertainty_band(0.9) == "high"
    assert uncertainty_band(0.5) == "low"


@pytest.mark.asyncio
async def test_hindsight_unavailable_without_key() -> None:
    service = HindsightService()
    with pytest.raises(HindsightUnavailableError):
        await service.retain_world("ws1", "test content")

    recall = await service.recall_context("ws1", "test query")
    assert recall["results"] == []


@pytest.mark.asyncio
async def test_staging_push_and_queue(patch_redis) -> None:
    buffer = StagingBuffer()
    sid = await buffer.push_candidate(
        {
            "content": "Task: API migration",
            "network": "experience",
            "confidence": 0.72,
            "provenance": {"source_type": "meeting", "source_id": "m1"},
            "entities": {"workspace_id": "ws1", "meeting_id": "m1"},
        }
    )
    assert sid.startswith("hindsight:staging:")

    item = await buffer.get(sid)
    assert item is not None
    assert item["content"] == "Task: API migration"

    queue = await buffer.get_workspace_queue("ws1")
    assert len(queue) == 1
    assert queue[0]["staging_id"] == sid


@pytest.mark.asyncio
async def test_staging_pop_removes_from_queue(patch_redis) -> None:
    buffer = StagingBuffer()
    sid = await buffer.push_candidate(
        {
            "content": "Decision: ship Friday",
            "network": "experience",
            "confidence": 0.8,
            "entities": {"workspace_id": "ws2"},
        }
    )
    popped = await buffer.pop(sid)
    assert popped is not None
    assert await buffer.get(sid) is None
    assert len(await buffer.get_workspace_queue("ws2")) == 0


@pytest.mark.asyncio
async def test_recall_with_epistemics_sorts_by_weight() -> None:
    service = HindsightService()

    async def fake_recall(workspace_id, query, networks=None, top_k=5):
        return {
            "results": [
                {"text": "opinion memory", "metadata": {"network": "opinion", "confidence": 0.95}},
                {"text": "world fact", "metadata": {"network": "world", "confidence": 0.8}},
            ]
        }

    with patch.object(service, "recall_context", fake_recall):
        results = await service.recall_with_epistemics("ws1", "API migration", top_k=5)
    assert len(results) == 2
    assert results[0]["network"] == "world"
    assert "epistemic_weight" in results[0]
    assert "uncertainty_band" in results[0]


@pytest.mark.asyncio
async def test_approve_staged_calls_retain(patch_redis) -> None:
    service = HindsightService()
    service.budget.check_and_increment = AsyncMock(return_value=True)  # type: ignore[method-assign]

    retained: list[dict] = []

    async def fake_retain(workspace_id, content, network, metadata=None):
        retained.append({"workspace_id": workspace_id, "content": content, "network": network})
        return {"ok": True}

    service._retain = fake_retain  # type: ignore[method-assign]

    sid = await service.stage_experience(
        workspace_id="ws1",
        content="Task: docs update",
        provenance=Provenance(source_type="meeting", source_id="m1"),
        confidence=0.72,
        temporal=TemporalBounds(tau_start="2026-06-14T10:00:00Z"),
        entities={"meeting_id": "m1"},
        task_id="t1",
    )
    ok = await service.approve_staged(sid)
    assert ok is True
    assert len(retained) == 1
    assert retained[0]["network"] == Network.EXPERIENCE.value


@pytest.mark.asyncio
async def test_auto_retain_high_confidence(patch_redis) -> None:
    service = HindsightService()
    service.budget.check_and_increment = AsyncMock(return_value=True)  # type: ignore[method-assign]
    service._retain = AsyncMock(return_value={"ok": True})  # type: ignore[method-assign]

    low_sid = await service.stage_experience(
        workspace_id="ws3",
        content="Low confidence task",
        provenance=Provenance(source_type="meeting", source_id="m1"),
        confidence=0.5,
        temporal=TemporalBounds(tau_start="2026-06-14T10:00:00Z"),
        entities={"meeting_id": "m1"},
    )
    high_sid = await service.stage_experience(
        workspace_id="ws3",
        content="High confidence task",
        provenance=Provenance(source_type="meeting", source_id="m1"),
        confidence=0.95,
        temporal=TemporalBounds(tau_start="2026-06-14T10:00:00Z"),
        entities={"meeting_id": "m1"},
    )

    promoted = await service.auto_retain_high_confidence("ws3", threshold=0.9)
    assert high_sid in promoted
    assert low_sid not in promoted
    assert await service.staging.get(high_sid) is None
    assert await service.staging.get(low_sid) is not None


@pytest.mark.asyncio
async def test_extraction_sets_memory_status_and_staging(
    client, auth_headers: dict,
) -> None:
    ws = await client.post("/api/workspaces", json={"name": "Memory WS"}, headers=auth_headers)
    ws_id = ws.json()["id"]
    create = await client.post(
        f"/api/workspaces/{ws_id}/meetings",
        json={"title": "Memory test"},
        headers=auth_headers,
    )
    meeting_id = create.json()["id"]
    await client.post(f"/api/meetings/{meeting_id}/start", headers=auth_headers)

    from app.services.meeting_service import meeting_service
    from app.workers.tasks.extraction import _extract_tasks_for_meeting

    await meeting_service.append_transcript_chunk(
        meeting_id,
        {"text": "Alice will complete the API migration by Friday."},
    )

    with patch.object(HindsightService, "recall_with_epistemics", AsyncMock(return_value=[])), patch.object(
        HindsightService,
        "stage_experience",
        AsyncMock(return_value="staging-test-id"),
    ), patch.object(
        HindsightService,
        "auto_retain_high_confidence",
        AsyncMock(return_value=[]),
    ):
        created = await _extract_tasks_for_meeting(meeting_id)
        assert created >= 1

    from beanie import PydanticObjectId
    from app.models.task import MemoryStatus, Task

    tasks = await Task.find(Task.meeting_id == PydanticObjectId(meeting_id)).to_list()
    assert len(tasks) >= 1
    assert tasks[0].staging_id == "staging-test-id"
    assert tasks[0].memory_status == MemoryStatus.PENDING
