from unittest.mock import AsyncMock, MagicMock, patch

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
    service.settings = MagicMock(hindsight_api_key="")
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



def test_experience_key_prefers_id() -> None:
    service = HindsightService()
    assert service.experience_key({"id": "exp-1", "text": "hello"}) == "exp-1"
    assert service.experience_key({"memory_id": "mem-2", "text": "hello"}) == "mem-2"
    key_from_hash = service.experience_key({"text": "no id here"})
    assert key_from_hash != "no id here"
    assert len(key_from_hash) == 64  # sha256 hex


def test_filter_unreflected() -> None:
    service = HindsightService()
    experiences = [
        {"id": "a", "text": "first"},
        {"id": "b", "text": "second"},
        {"text": "third"},
    ]
    reflected = {service.experience_key(experiences[0])}
    filtered = service.filter_unreflected(experiences, reflected)
    assert len(filtered) == 2
    assert filtered[0]["id"] == "b"


@pytest.mark.asyncio
async def test_get_reflected_keys_union() -> None:
    from beanie import PydanticObjectId

    from app.models.hindsight_staging_audit import ReflectLog

    ws_id = PydanticObjectId()
    await ReflectLog(
        workspace_id=ws_id,
        reflected_experience_keys=["key-a", "key-b"],
        created_by="test",
    ).insert()
    await ReflectLog(
        workspace_id=ws_id,
        reflected_experience_keys=["key-b", "key-c"],
        created_by="test",
    ).insert()

    service = HindsightService()
    keys = await service.get_reflected_keys(str(ws_id))
    assert keys == {"key-a", "key-b", "key-c"}


@pytest.mark.asyncio
async def test_run_reflect_opinion_metadata() -> None:
    from beanie import PydanticObjectId

    from app.hindsight.service import hindsight_service
    from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
    from app.workers.tasks.extraction import _run_reflect_for_workspace

    user_id = PydanticObjectId()
    ws = await Workspace(
        name="Reflect WS",
        slug="reflect-ws-test",
        invite_code="hash",
        invite_code_raw="RAW",
        members=[WorkspaceMember(user_id=user_id, role=WorkspaceRole.LEAD)],
        created_by=str(user_id),
    ).insert()
    workspace_id = str(ws.id)

    experiences = [{"id": f"exp-{i}", "text": f"Experience {i}"} for i in range(6)]
    opinion_calls: list[dict] = []

    async def fake_retain_opinion(ws_id, content, metadata=None):
        opinion_calls.append(metadata or {})
        return {"id": f"op-{len(opinion_calls)}"}

    with (
        patch.object(hindsight_service, "reflect_workspace", AsyncMock(return_value={"response": "summary"})),
        patch.object(hindsight_service, "retain_observation", AsyncMock(return_value={"id": "obs-1"})),
        patch.object(hindsight_service, "recall_with_epistemics", AsyncMock(return_value=experiences)),
        patch.object(hindsight_service, "get_reflected_keys", AsyncMock(return_value=set())),
        patch.object(hindsight_service, "retain_opinion", fake_retain_opinion),
        patch("app.integrations.groq.GroqLLMService") as mock_llm_cls,
    ):
        mock_llm_cls.return_value.synthesize_beliefs = AsyncMock(
            return_value=[{"content": "Team underestimates API work", "confidence": 0.8, "type": "team_behavior"}]
        )
        result = await _run_reflect_for_workspace(
            workspace_id,
            prompt="test reflect",
            log_created_by="manual",
        )

    assert result.get("error") is None
    assert len(opinion_calls) == 1
    assert opinion_calls[0]["derived_from"] == [f"exp-{i}" for i in range(6)]
    assert opinion_calls[0]["source_count"] == 6

    from app.models.hindsight_staging_audit import ReflectLog

    logs = await ReflectLog.find(ReflectLog.workspace_id == ws.id).to_list()
    assert len(logs) == 1
    assert logs[0].reflected_experience_keys == [f"exp-{i}" for i in range(6)]
