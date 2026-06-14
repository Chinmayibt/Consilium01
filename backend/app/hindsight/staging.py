import json
from typing import Any, Dict, List, Optional

from app.core.redis import get_redis

STAGING_TTL = 3600


class StagingBuffer:
    async def push_experience(self, workspace_id: str, meeting_id: str, item: Dict[str, Any]) -> None:
        redis = get_redis()
        key = f"staging:experience:{workspace_id}:{meeting_id}"
        await redis.rpush(key, json.dumps(item))
        await redis.expire(key, STAGING_TTL)

    async def get_experiences(self, workspace_id: str, meeting_id: str) -> List[Dict[str, Any]]:
        redis = get_redis()
        key = f"staging:experience:{workspace_id}:{meeting_id}"
        raw = await redis.lrange(key, 0, -1)
        return [json.loads(r) for r in raw]

    async def clear_experiences(self, workspace_id: str, meeting_id: str) -> None:
        redis = get_redis()
        await redis.delete(f"staging:experience:{workspace_id}:{meeting_id}")

    async def push_opinion(self, workspace_id: str, user_id: str, item: Dict[str, Any]) -> None:
        redis = get_redis()
        key = f"staging:opinion:{workspace_id}:{user_id}"
        await redis.rpush(key, json.dumps(item))
        await redis.expire(key, STAGING_TTL)
