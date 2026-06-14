from fastapi import APIRouter, Depends, Request

from app.api.deps import get_current_user
from app.models.user import User
from app.schemas import GitHubConnectRequest, GitHubStatusResponse, GitHubValidateResponse, MessageResponse
from app.services.github_service import github_service

router = APIRouter(tags=["github"])


@router.post("/api/workspaces/{workspace_id}/github/connect", response_model=GitHubStatusResponse)
async def connect_github(
    workspace_id: str,
    data: GitHubConnectRequest,
    user: User = Depends(get_current_user),
) -> GitHubStatusResponse:
    return await github_service.connect(workspace_id, user.id, data)


@router.delete("/api/workspaces/{workspace_id}/github/disconnect", response_model=GitHubStatusResponse)
async def disconnect_github(
    workspace_id: str, user: User = Depends(get_current_user)
) -> GitHubStatusResponse:
    return await github_service.disconnect(workspace_id, user.id)


@router.get("/api/workspaces/{workspace_id}/github/status", response_model=GitHubStatusResponse)
async def github_status(
    workspace_id: str, user: User = Depends(get_current_user)
) -> GitHubStatusResponse:
    return await github_service.status(workspace_id, user.id)


@router.post("/github/webhook")
async def github_webhook(request: Request) -> dict:
    return await github_service.handle_webhook(request)


@router.get(
    "/api/workspaces/{workspace_id}/github/validate/{task_id}",
    response_model=GitHubValidateResponse,
)
async def validate_task(
    workspace_id: str, task_id: str, user: User = Depends(get_current_user)
) -> GitHubValidateResponse:
    return await github_service.validate_task(workspace_id, task_id, user.id)
