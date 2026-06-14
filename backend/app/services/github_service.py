from datetime import datetime, timezone
from typing import Any, Dict, Optional

from beanie import PydanticObjectId
from fastapi import HTTPException, Request, status

from app.integrations.github_app import (
    get_ci_status,
    get_webhook_secret,
    is_pr_merged,
    parse_task_key_from_payload,
    verify_github_signature,
)
from app.models.github_webhook_event import GitHubWebhookEvent
from app.models.task import Task, TaskStatus
from app.models.workspace import Workspace
from app.schemas import GitHubConnectRequest, GitHubStatusResponse, GitHubValidateResponse
from app.services.permissions import get_workspace_or_404, require_workspace_lead


class GitHubService:
    async def connect(
        self, workspace_id: str, user_id: PydanticObjectId, data: GitHubConnectRequest
    ) -> GitHubStatusResponse:
        await require_workspace_lead(workspace_id, user_id)
        ws = await get_workspace_or_404(workspace_id)
        ws.github_app_installation_id = data.installation_id
        ws.github_repo = data.repo
        ws.updated_at = datetime.now(timezone.utc)
        await ws.save()
        return GitHubStatusResponse(connected=True, repo=data.repo, installation_id=data.installation_id)

    async def disconnect(self, workspace_id: str, user_id: PydanticObjectId) -> GitHubStatusResponse:
        await require_workspace_lead(workspace_id, user_id)
        ws = await get_workspace_or_404(workspace_id)
        ws.github_app_installation_id = None
        ws.github_repo = None
        ws.github_webhook_secret = None
        ws.updated_at = datetime.now(timezone.utc)
        await ws.save()
        return GitHubStatusResponse(connected=False)

    async def status(self, workspace_id: str, user_id: PydanticObjectId) -> GitHubStatusResponse:
        await require_workspace_lead(workspace_id, user_id)
        ws = await get_workspace_or_404(workspace_id)
        return GitHubStatusResponse(
            connected=bool(ws.github_app_installation_id),
            repo=ws.github_repo,
            installation_id=ws.github_app_installation_id,
        )

    async def handle_webhook(self, request: Request) -> Dict[str, Any]:
        body = await request.body()
        signature = request.headers.get("X-Hub-Signature-256")
        delivery_id = request.headers.get("X-GitHub-Delivery", "")
        event_type = request.headers.get("X-GitHub-Event", "unknown")

        existing = await GitHubWebhookEvent.find_one(GitHubWebhookEvent.delivery_id == delivery_id)
        if existing:
            return {"status": "duplicate", "delivery_id": delivery_id}

        import json
        payload = json.loads(body)
        repo_full = payload.get("repository", {}).get("full_name")
        workspace = None
        if repo_full:
            workspace = await Workspace.find_one(
                Workspace.github_repo == repo_full, Workspace.deleted_at == None
            )
        secret = get_webhook_secret(workspace.github_webhook_secret if workspace else None)
        if secret and not verify_github_signature(body, signature, secret):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")

        ws_id = workspace.id if workspace else PydanticObjectId()
        event = GitHubWebhookEvent(
            workspace_id=ws_id,
            event_type=event_type,
            delivery_id=delivery_id or f"unknown-{datetime.now(timezone.utc).timestamp()}",
            payload=payload,
        )
        task_key = parse_task_key_from_payload(payload)
        event.task_key = task_key
        if task_key and workspace:
            task = await Task.find_one(
                Task.workspace_id == workspace.id,
                Task.task_key == task_key,
                Task.deleted_at == None,
            )
            if task:
                event.task_id = task.id
                await self._update_task_from_event(task, event_type, payload, workspace)
        event.processed = True
        event.processed_at = datetime.now(timezone.utc)
        await event.insert()
        return {"status": "ok", "task_key": task_key}

    async def _update_task_from_event(
        self, task: Task, event_type: str, payload: dict, workspace: Workspace
    ) -> None:
        if event_type == "pull_request" and is_pr_merged(payload):
            pr = payload.get("pull_request", {})
            task.status = TaskStatus.DONE
            task.git_evidence.pr_number = pr.get("number")
            task.git_evidence.pr_url = pr.get("html_url")
            task.git_evidence.pr_title = pr.get("title")
            task.git_evidence.merged_at = datetime.now(timezone.utc)
            task.git_evidence.merged_by = pr.get("merged_by", {}).get("login")
            task.updated_at = datetime.now(timezone.utc)
            await task.save()
        elif event_type == "check_run":
            ci = get_ci_status(payload)
            task.git_evidence.ci_status = ci
            if ci == "failed" and workspace.settings.require_ci_pass:
                task.status = TaskStatus.BLOCKERS
            task.updated_at = datetime.now(timezone.utc)
            await task.save()

    async def validate_task(
        self, workspace_id: str, task_id: str, user_id: PydanticObjectId
    ) -> GitHubValidateResponse:
        await require_workspace_lead(workspace_id, user_id)
        task = await Task.get(PydanticObjectId(task_id))
        if not task or task.deleted_at:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Task not found")
        return GitHubValidateResponse(
            task_id=str(task.id),
            task_key=task.task_key,
            meeting_claim=task.evidence,
            git_evidence=task.git_evidence.model_dump(),
            confidence=task.confidence,
            status=task.status.value,
        )


github_service = GitHubService()
