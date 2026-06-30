import asyncio
from datetime import datetime, timezone

from beanie import PydanticObjectId

from app.core.logging import get_logger
from app.workers.celery_app import celery_app

logger = get_logger(__name__)


async def _init_db():
    from app.core.database import init_models
    from app.core.redis import connect_redis
    await init_models()
    try:
        await connect_redis()
    except Exception:
        pass


def _run_async(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def _fallback_summary_from_transcript(transcript: str) -> dict:
    lines = [line.strip() for line in transcript.split("\n") if line.strip()]
    preview = " ".join(lines[:3])[:500]
    return {
        "summary": preview or "Meeting ended. No transcript content to summarize.",
        "action_items": lines[:3],
        "key_decisions": [],
    }


def _parse_confidence(value: object) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        lowered = value.lower()
        if lowered in {"high", "medium", "low"}:
            return {"high": 0.9, "medium": 0.6, "low": 0.3}[lowered]
        try:
            return float(value)
        except ValueError:
            return 0.5
    return 0.5


def _fallback_tasks_from_transcript(transcript: str, action_items: list | None = None) -> list:
    if action_items:
        return [
            {
                "title": item,
                "description": item,
                "status": "To Do",
                "confidence": 0.5,
                "evidence": item,
            }
            for item in action_items[:5]
        ]
    lines = [line.strip() for line in transcript.split("\n") if len(line.strip()) > 10]
    return [
        {
            "title": line[:80],
            "description": line,
            "status": "To Do",
            "confidence": 0.4,
            "evidence": line,
        }
        for line in lines[:5]
    ]


async def _process_meeting_artifacts(meeting_id: str) -> dict:
    """Generate summary, decisions, action items, and sync Kanban from transcript."""
    await _init_db()
    from app.hindsight.service import hindsight_service
    from app.integrations.groq import GroqLLMService, GroqUnavailableError
    from app.models.meeting import Meeting

    meeting = await Meeting.get(PydanticObjectId(meeting_id))
    if not meeting or meeting.deleted_at:
        return {"meeting_id": meeting_id, "error": "not_found"}

    kanban_result: dict = {}
    transcript = meeting.full_transcript()
    if transcript:
        llm = GroqLLMService()
        summary_data = _fallback_summary_from_transcript(transcript)
        try:
            summary_data = await llm.summarize_meeting(transcript)
        except GroqUnavailableError as exc:
            logger.warning("Groq unavailable; using fallback summary", extra={"meeting_id": meeting_id})
            summary_data = _fallback_summary_from_transcript(transcript)
            if "rate limit" in str(exc).lower():
                summary_data["summary"] = (
                    "Meeting ended. AI summary temporarily unavailable (Groq rate limit). "
                    "Use Regenerate summary in a moment."
                )
            else:
                summary_data["summary"] = (
                    "Meeting ended. AI summary unavailable (GROQ_API_KEY not set in the running API process)."
                )
        except Exception:
            logger.exception("Summary generation failed; using fallback", extra={"meeting_id": meeting_id})

        meeting.summary = summary_data.get("summary") or _fallback_summary_from_transcript(transcript)["summary"]
        meeting.action_items = summary_data.get("action_items", [])
        meeting.key_decisions = summary_data.get("key_decisions", [])
        meeting.updated_at = datetime.now(timezone.utc)
        await meeting.save()

        await _retain_meeting_experiences(meeting)

        from app.services.kanban_automation import rebuild_kanban_for_workspace

        try:
            kanban_result = await rebuild_kanban_for_workspace(
                str(meeting.workspace_id),
                trigger_meeting_id=meeting_id,
                fresh=False,
            )
        except Exception:
            logger.exception("Kanban rebuild failed after meeting end", extra={"meeting_id": meeting_id})

    created = kanban_result.get("created", 0)
    updated = kanban_result.get("updated", 0)
    return {
        "meeting_id": meeting_id,
        "tasks_created": created,
        "tasks_moved": updated,
        "kanban": kanban_result,
    }


@celery_app.task(name="app.workers.tasks.extraction.process_meeting_artifacts", bind=True, max_retries=3)
def process_meeting_artifacts(self, meeting_id: str) -> dict:
    return _run_async(_process_meeting_artifacts(meeting_id))


async def _retain_meeting_experiences(meeting) -> None:
    from app.core.config import get_settings
    from app.hindsight.service import hindsight_service

    workspace_id = str(meeting.workspace_id)
    meeting_id = str(meeting.id)
    settings = get_settings()
    tau_start = (meeting.started_at or meeting.created_at).isoformat() if (meeting.started_at or meeting.created_at) else None
    tau_end = meeting.ended_at.isoformat() if meeting.ended_at else None

    items: list[tuple[str, float]] = []
    if meeting.summary:
        items.append((f"Meeting summary: {meeting.summary}", 0.85))
    for decision in meeting.key_decisions or []:
        items.append((f"Decision: {decision}", 0.9))
    for action in meeting.action_items or []:
        items.append((f"Action item: {action}", 0.8))

    for content, confidence in items:
        try:
            await hindsight_service.retain_experience(
                workspace_id,
                content,
                {
                    "meeting_id": meeting_id,
                    "confidence": confidence,
                    "source_type": "meeting",
                    "llm_model": settings.groq_summary_model,
                    "tau_start": tau_start,
                    "tau_end": tau_end,
                },
            )
        except Exception:
            logger.exception("Failed to retain meeting experience", extra={"meeting_id": meeting_id})


@celery_app.task(name="app.workers.tasks.extraction.extract_tasks_pass1", bind=True, max_retries=3)
def extract_tasks_pass1(self, workspace_id: str, fresh: bool = True) -> dict:
    return _run_async(_extract_tasks_pass1(workspace_id, fresh=fresh))


async def _extract_tasks_pass1(workspace_id: str, *, fresh: bool = True) -> dict:
    await _init_db()
    from app.services.kanban_automation import rebuild_kanban_for_workspace

    result = await rebuild_kanban_for_workspace(workspace_id, fresh=fresh)
    return {
        "workspace_id": workspace_id,
        "created": result.get("created", 0),
        "updated": result.get("updated", 0),
        "fresh": fresh,
    }


@celery_app.task(name="app.workers.tasks.extraction.move_tasks_pass2", bind=True, max_retries=3)
def move_tasks_pass2(self, workspace_id: str) -> dict:
    return _run_async(_move_tasks_pass2(workspace_id))


async def _move_tasks_pass2(workspace_id: str) -> dict:
    await _init_db()
    from app.models.meeting import Meeting, MeetingStatus

    meeting = await Meeting.find(
        Meeting.workspace_id == PydanticObjectId(workspace_id),
        Meeting.deleted_at == None,
        Meeting.status == MeetingStatus.ENDED,
    ).sort(-Meeting.created_at).first_or_none()
    if not meeting:
        return {"moved": 0}
    from app.services.kanban_automation import rebuild_kanban_for_workspace

    result = await rebuild_kanban_for_workspace(
        workspace_id, trigger_meeting_id=str(meeting.id), fresh=False
    )
    return {"moved": result.get("updated", 0)}


@celery_app.task(name="app.workers.tasks.extraction.process_meeting", bind=True, max_retries=3)
def process_meeting(self, meeting_id: str) -> dict:
    return process_meeting_artifacts.apply_async(args=[meeting_id]).get()


def _meeting_workspace_sync(meeting_id: str) -> str:
    return _run_async(_get_meeting_workspace(meeting_id))


async def _get_meeting_workspace(meeting_id: str) -> str:
    await _init_db()
    from app.models.meeting import Meeting
    meeting = await Meeting.get(PydanticObjectId(meeting_id))
    return str(meeting.workspace_id) if meeting else ""


@celery_app.task(name="app.workers.tasks.extraction.weekly_reflect", bind=True)
def weekly_reflect(self) -> dict:
    return _run_async(_weekly_reflect())


async def _run_reflect_for_workspace(
    workspace_id: str,
    *,
    prompt: str,
    log_created_by: str,
) -> dict:
    """Shared reflect pipeline for weekly and manual triggers."""
    from app.core.config import get_settings
    from app.hindsight.service import HindsightUnavailableError, hindsight_service
    from app.integrations.groq import GroqLLMService, GroqUnavailableError as GroqErr
    from app.models.hindsight_staging_audit import ReflectLog
    from app.models.workspace import Workspace

    settings = get_settings()
    llm = GroqLLMService()

    ws = await Workspace.get(PydanticObjectId(workspace_id))
    if not ws or ws.deleted_at:
        return {"error": "workspace_not_found"}

    try:
        reflect_result = await hindsight_service.reflect_workspace(
            workspace_id, prompt, networks=["experience", "world"]
        )
    except HindsightUnavailableError as e:
        return {"error": str(e)}

    observation_text = (
        reflect_result.get("response")
        or reflect_result.get("result")
        or reflect_result.get("text")
        or str(reflect_result)[:2000]
    )
    observation_id = None
    try:
        obs = await hindsight_service.retain_observation(
            workspace_id,
            observation_text[:4000],
            {
                "workspace_id": workspace_id,
                "type": "reflect_summary",
                "source_type": "reflect",
                "source_id": workspace_id,
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "created_by": log_created_by,
            },
        )
        observation_id = str(obs.get("id", ""))
    except Exception:
        logger.exception("Failed to retain observation", extra={"workspace_id": workspace_id})

    experiences = await hindsight_service.recall_with_epistemics(
        workspace_id,
        "meeting tasks decisions action items",
        networks=["experience"],
        top_k=100,
    )
    reflected_keys = await hindsight_service.get_reflected_keys(workspace_id)
    unreflected = hindsight_service.filter_unreflected(experiences, reflected_keys)
    experience_texts = [e["text"] for e in unreflected if e.get("text")]

    opinion_ids: list[str] = []
    source_keys: list[str] = []

    if len(experience_texts) >= 5:
        try:
            beliefs = await llm.synthesize_beliefs(experience_texts)
            source_keys = [
                hindsight_service.experience_key(e)
                for e in unreflected
                if e.get("text")
            ][:50]

            for belief in beliefs:
                content = belief.get("content", "")
                if not content:
                    continue
                result = await hindsight_service.retain_opinion(
                    workspace_id,
                    content,
                    {
                        "workspace_id": workspace_id,
                        "confidence": belief.get("confidence", 0.65),
                        "type": belief.get("type", "team_behavior"),
                        "source_type": "reflect",
                        "source_id": workspace_id,
                        "llm_model": settings.groq_model,
                        "derived_from": source_keys,
                        "source_count": len(experience_texts),
                        "created_by": log_created_by,
                    },
                )
                opinion_ids.append(str(result.get("id", content[:32])))
        except GroqErr:
            pass
        except Exception:
            logger.exception("Belief synthesis failed", extra={"workspace_id": workspace_id})

    await ReflectLog(
        workspace_id=ws.id,
        opinion_ids=opinion_ids,
        observation_id=observation_id,
        experience_count=len(experience_texts),
        reflected_experience_keys=source_keys,
        prompt=prompt,
        created_by=log_created_by,
    ).insert()

    return {
        "workspace_id": workspace_id,
        "observation_id": observation_id,
        "opinion_ids": opinion_ids,
        "experience_count": len(experience_texts),
    }


async def _weekly_reflect() -> dict:
    await _init_db()
    from app.models.workspace import Workspace

    workspaces = await Workspace.find(Workspace.deleted_at == None).to_list()
    reflected = 0
    for ws in workspaces:
        workspace_id = str(ws.id)
        try:
            result = await _run_reflect_for_workspace(
                workspace_id,
                prompt=(
                    "Synthesize weekly project state: completed tasks, open blockers, "
                    "team velocity, and recurring patterns."
                ),
                log_created_by="system",
            )
            if not result.get("error"):
                reflected += 1
        except Exception:
            logger.exception("Weekly reflect failed", extra={"workspace_id": workspace_id})
    return {"reflected": reflected}


async def reflect_workspace_manual(workspace_id: str) -> dict:
    await _init_db()
    return await _run_reflect_for_workspace(
        workspace_id,
        prompt=(
            "Synthesize project state: blockers, velocity, recurring patterns, and team behaviors."
        ),
        log_created_by="manual",
    )
