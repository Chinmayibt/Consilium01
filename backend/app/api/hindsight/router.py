from datetime import datetime, timezone

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_user
from app.hindsight.service import HindsightUnavailableError, hindsight_service
from app.models.hindsight_staging_audit import HindsightStagingAudit
from app.models.task import MemoryStatus, Task
from app.models.user import User
from app.schemas.hindsight import (
    ReflectResponse,
    StagingItemResponse,
    StagingQueueResponse,
    StagingRejectRequest,
)
from app.services.permissions import require_workspace_lead
from app.workers.tasks.extraction import reflect_workspace_manual

router = APIRouter(tags=["hindsight"])


@router.get(
    "/api/workspaces/{workspace_id}/hindsight/staging",
    response_model=StagingQueueResponse,
)
async def list_staging(
    workspace_id: str, user: User = Depends(get_current_user)
) -> StagingQueueResponse:
    await require_workspace_lead(workspace_id, user.id)
    queue = await hindsight_service.staging.get_workspace_queue(workspace_id)
    items: list[StagingItemResponse] = []
    for candidate in queue:
        task_id = candidate.get("task_id")
        task_title = None
        task_evidence = None
        if task_id:
            task = await Task.get(PydanticObjectId(task_id))
            if task and not task.deleted_at:
                task_title = task.title
                task_evidence = task.evidence
        items.append(
            StagingItemResponse(
                staging_id=candidate["staging_id"],
                content=candidate.get("content", ""),
                network=candidate.get("network", "experience"),
                confidence=float(candidate.get("confidence", 0.5)),
                provenance=candidate.get("provenance") or {},
                temporal=candidate.get("temporal"),
                entities=candidate.get("entities") or {},
                task_id=task_id,
                task_title=task_title,
                task_evidence=task_evidence,
                staged_at=candidate.get("staged_at"),
            )
        )
    return StagingQueueResponse(items=items, total=len(items))


@router.post(
    "/api/workspaces/{workspace_id}/hindsight/staging/{staging_id}/approve",
    response_model=StagingItemResponse,
)
async def approve_staging(
    workspace_id: str,
    staging_id: str,
    user: User = Depends(get_current_user),
) -> StagingItemResponse:
    await require_workspace_lead(workspace_id, user.id)
    candidate = await hindsight_service.staging.get(staging_id)
    if not candidate:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Staging item not found")
    ws_in_candidate = (candidate.get("entities") or {}).get("workspace_id")
    if ws_in_candidate and ws_in_candidate != workspace_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Staging item belongs to another workspace")

    try:
        ok = await hindsight_service.approve_staged(staging_id)
    except HindsightUnavailableError as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e)) from e
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Staging item not found")

    task_id = candidate.get("task_id")
    if task_id:
        task = await Task.get(PydanticObjectId(task_id))
        if task and not task.deleted_at:
            task.memory_status = MemoryStatus.RETAINED
            task.updated_at = datetime.now(timezone.utc)
            await task.save()

    await HindsightStagingAudit(
        workspace_id=PydanticObjectId(workspace_id),
        staging_id=staging_id,
        action="approve",
        actor_id=user.id,
        task_id=PydanticObjectId(task_id) if task_id else None,
        content_preview=candidate.get("content", "")[:200],
        created_by=str(user.id),
    ).insert()

    return StagingItemResponse(
        staging_id=staging_id,
        content=candidate.get("content", ""),
        network=candidate.get("network", "experience"),
        confidence=float(candidate.get("confidence", 0.5)),
        provenance=candidate.get("provenance") or {},
        task_id=task_id,
        task_title=None,
    )


@router.post(
    "/api/workspaces/{workspace_id}/hindsight/staging/{staging_id}/reject",
    response_model=StagingItemResponse,
)
async def reject_staging(
    workspace_id: str,
    staging_id: str,
    data: StagingRejectRequest,
    user: User = Depends(get_current_user),
) -> StagingItemResponse:
    await require_workspace_lead(workspace_id, user.id)
    candidate = await hindsight_service.staging.get(staging_id)
    if not candidate:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Staging item not found")

    await hindsight_service.reject_staged(staging_id, data.reason)

    task_id = candidate.get("task_id")
    if task_id:
        task = await Task.get(PydanticObjectId(task_id))
        if task and not task.deleted_at:
            task.memory_status = MemoryStatus.REJECTED
            task.updated_at = datetime.now(timezone.utc)
            await task.save()

    await HindsightStagingAudit(
        workspace_id=PydanticObjectId(workspace_id),
        staging_id=staging_id,
        action="reject",
        actor_id=user.id,
        reason=data.reason,
        task_id=PydanticObjectId(task_id) if task_id else None,
        content_preview=candidate.get("content", "")[:200],
        created_by=str(user.id),
    ).insert()

    return StagingItemResponse(
        staging_id=staging_id,
        content=candidate.get("content", ""),
        confidence=float(candidate.get("confidence", 0.5)),
        task_id=task_id,
    )


@router.post(
    "/api/workspaces/{workspace_id}/hindsight/reflect",
    response_model=ReflectResponse,
)
async def trigger_reflect(
    workspace_id: str, user: User = Depends(get_current_user)
) -> ReflectResponse:
    await require_workspace_lead(workspace_id, user.id)
    result = await reflect_workspace_manual(workspace_id)
    if result.get("error"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=result["error"])
    return ReflectResponse(
        workspace_id=workspace_id,
        observation_id=result.get("observation_id"),
        opinion_ids=result.get("opinion_ids", []),
        experience_count=result.get("experience_count", 0),
        message="Reflect completed",
    )
