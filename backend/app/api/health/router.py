from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@router.get("/api/health")
async def api_health() -> dict:
    return {"status": "ok", "service": "consilium-api"}
