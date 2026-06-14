import pytest

from app.hindsight.service import HindsightService, HindsightUnavailableError


@pytest.mark.asyncio
async def test_hindsight_unavailable_without_key() -> None:
    service = HindsightService()
    with pytest.raises(HindsightUnavailableError):
        await service.retain_world("ws1", "test content")

    recall = await service.recall_context("ws1", "test query")
    assert recall["results"] == []
