from app.core.redis import get_redis

HOURLY_LIMIT = 100
TTL = 3600


class BudgetTracker:
    async def check_and_increment(self, workspace_id: str) -> bool:
        redis = get_redis()
        key = f"rate_limit:hindsight:{workspace_id}"
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, TTL)
        return count <= HOURLY_LIMIT

    async def get_usage(self, workspace_id: str) -> int:
        redis = get_redis()
        val = await redis.get(f"rate_limit:hindsight:{workspace_id}")
        return int(val or 0)
