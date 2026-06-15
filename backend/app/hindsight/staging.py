import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.core.redis import get_redis

PREFIX = "hindsight:staging"


class StagingBuffer:
    def __init__(self) -> None:
        self.settings = get_settings()

    @property
    def ttl(self) -> int:
        return self.settings.hindsight_staging_ttl

    def _queue_key(self, workspace_id: str) -> str:
        return f"{PREFIX}:queue:{workspace_id}"

    async def push_candidate(self, candidate: Dict[str, Any]) -> str:
        redis = get_redis()
        staging_id = candidate.get("staging_id") or f"{PREFIX}:{uuid.uuid4().hex}"
        candidate = {
            **candidate,
            "staging_id": staging_id,
            "staged_at": candidate.get("staged_at") or datetime.now(timezone.utc).isoformat(),
        }
        await redis.setex(staging_id, self.ttl, json.dumps(candidate))

        workspace_id = (candidate.get("entities") or {}).get("workspace_id")
        if workspace_id:
            await redis.zadd(
                self._queue_key(workspace_id),
                {staging_id: datetime.now(timezone.utc).timestamp()},
            )
        return staging_id

    async def get(self, staging_id: str) -> Optional[Dict[str, Any]]:
        redis = get_redis()
        raw = await redis.get(staging_id)
        if not raw:
            return None
        return json.loads(raw)

    async def pop(self, staging_id: str) -> Optional[Dict[str, Any]]:
        redis = get_redis()
        raw = await redis.get(staging_id)
        if not raw:
            return None
        await redis.delete(staging_id)
        candidate = json.loads(raw)
        workspace_id = (candidate.get("entities") or {}).get("workspace_id")
        if workspace_id:
            await redis.zrem(self._queue_key(workspace_id), staging_id)
        return candidate

    async def remove_from_queue(self, workspace_id: str, staging_id: str) -> None:
        redis = get_redis()
        await redis.zrem(self._queue_key(workspace_id), staging_id)

    async def get_workspace_queue(self, workspace_id: str) -> List[Dict[str, Any]]:
        redis = get_redis()
        ids = await redis.zrange(self._queue_key(workspace_id), 0, -1)
        items: List[Dict[str, Any]] = []
        stale: List[str] = []
        for sid in ids:
            sid_str = sid.decode() if isinstance(sid, bytes) else sid
            data = await self.get(sid_str)
            if data:
                items.append(data)
            else:
                stale.append(sid_str)
        for sid in stale:
            await redis.zrem(self._queue_key(workspace_id), sid)
        return items

    async def get_all_for_workspace(self, workspace_id: str) -> List[Dict[str, Any]]:
        return await self.get_workspace_queue(workspace_id)

    # Legacy helpers (meeting-scoped list) — kept for compatibility
    async def push_experience(self, workspace_id: str, meeting_id: str, item: Dict[str, Any]) -> str:
        entities = item.get("entities") or {}
        entities.setdefault("workspace_id", workspace_id)
        entities.setdefault("meeting_id", meeting_id)
        candidate = {
            "content": item.get("content", ""),
            "network": item.get("network", "experience"),
            "confidence": item.get("confidence", item.get("metadata", {}).get("confidence", 0.5)),
            "provenance": item.get("provenance", {"source_type": "meeting", "source_id": meeting_id}),
            "temporal": item.get("temporal"),
            "entities": entities,
            "metadata": item.get("metadata", {}),
        }
        return await self.push_candidate(candidate)

    async def get_experiences(self, workspace_id: str, meeting_id: str) -> List[Dict[str, Any]]:
        queue = await self.get_workspace_queue(workspace_id)
        return [c for c in queue if (c.get("entities") or {}).get("meeting_id") == meeting_id]

    async def clear_experiences(self, workspace_id: str, meeting_id: str) -> None:
        queue = await self.get_experiences(workspace_id, meeting_id)
        for item in queue:
            await self.pop(item["staging_id"])

    async def push_opinion(self, workspace_id: str, user_id: str, item: Dict[str, Any]) -> str:
        entities = item.get("entities") or {}
        entities.setdefault("workspace_id", workspace_id)
        entities.setdefault("user_id", user_id)
        candidate = {
            "content": item.get("content", ""),
            "network": "opinion",
            "confidence": item.get("confidence", 0.65),
            "provenance": item.get("provenance", {"source_type": "user_feedback", "source_id": user_id}),
            "entities": entities,
        }
        return await self.push_candidate(candidate)
