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


async def _process_meeting_artifacts(meeting_id: str, *, include_tasks: bool = True) -> dict:
    """Generate summary, decisions, action items, and tasks from transcript_chunks."""
    await _init_db()
    from app.hindsight.service import hindsight_service
    from app.integrations.groq import GroqLLMService, GroqUnavailableError
    from app.models.meeting import Meeting, MeetingStatus

    meeting = await Meeting.get(PydanticObjectId(meeting_id))
    if not meeting or meeting.deleted_at:
        return {"meeting_id": meeting_id, "error": "not_found"}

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

    created, moved = 0, 0
    if include_tasks:
        created = await _extract_tasks_for_meeting(meeting_id)
        moved = await _move_tasks_for_meeting(meeting_id)
    return {"meeting_id": meeting_id, "tasks_created": created, "tasks_moved": moved}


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


async def _extract_tasks_for_meeting(meeting_id: str) -> int:
    await _init_db()
    from app.core.config import get_settings
    from app.core.security import generate_task_key
    from app.hindsight.service import hindsight_service
    from app.hindsight.types import Provenance, TemporalBounds, utc_now_iso
    from app.integrations.groq import GroqLLMService, GroqUnavailableError
    from app.models.meeting import Meeting
    from app.models.task import MemoryStatus, Task, TaskStatus
    from app.models.user import User

    meeting = await Meeting.get(PydanticObjectId(meeting_id))
    if not meeting:
        return 0

    workspace_id = str(meeting.workspace_id)
    transcript = meeting.full_transcript()
    if not transcript:
        return 0

    settings = get_settings()
    llm = GroqLLMService()
    context = ""
    try:
        recalled = await hindsight_service.recall_with_epistemics(
            workspace_id,
            transcript[:1000],
            networks=["world", "experience", "opinion"],
            top_k=10,
        )
        context = "\n".join(
            f"[{r['network']} | confidence:{r['confidence']:.2f}] {r['text']}"
            for r in recalled
        )
    except Exception:
        pass

    try:
        extracted = await llm.extract_tasks(transcript, context)
    except GroqUnavailableError:
        logger.info("Groq unavailable; using fallback task extraction", extra={"meeting_id": meeting_id})
        extracted = _fallback_tasks_from_transcript(transcript, meeting.action_items)
    except Exception:
        logger.exception("Task extraction failed; using fallback", extra={"meeting_id": meeting_id})
        extracted = _fallback_tasks_from_transcript(transcript, meeting.action_items)

    if not extracted:
        extracted = _fallback_tasks_from_transcript(transcript, meeting.action_items)

    tau_start = (meeting.started_at or meeting.created_at).isoformat() if (meeting.started_at or meeting.created_at) else utc_now_iso()
    tau_end = meeting.ended_at.isoformat() if meeting.ended_at else None
    temporal = TemporalBounds(tau_start=tau_start, tau_end=tau_end)

    created = 0
    for item in extracted:
        title = item.get("title", "Untitled")
        existing = await Task.find_one(
            Task.workspace_id == PydanticObjectId(workspace_id),
            Task.meeting_id == meeting.id,
            Task.title == title,
            Task.deleted_at == None,
        )
        confidence = _parse_confidence(item.get("confidence", 0.5))

        if existing:
            status_str = item.get("status", "To Do")
            try:
                existing.status = TaskStatus(status_str)
            except ValueError:
                pass
            existing.evidence = item.get("evidence")
            existing.confidence = confidence
            existing.updated_at = datetime.now(timezone.utc)
            await existing.save()
            continue

        assignee_id = None
        assignee_name = item.get("assignee")
        if assignee_name:
            users = await User.find(User.deleted_at == None).to_list()
            for u in users:
                if assignee_name.lower() in u.name.lower():
                    assignee_id = u.id
                    break

        key = generate_task_key()
        while await Task.find_one(Task.task_key == key):
            key = generate_task_key()

        status_str = item.get("status", "To Do")
        try:
            task_status = TaskStatus(status_str)
        except ValueError:
            task_status = TaskStatus.TODO

        task = Task(
            workspace_id=PydanticObjectId(workspace_id),
            meeting_id=meeting.id,
            title=title,
            description=item.get("description", ""),
            assignee=assignee_id,
            status=task_status,
            task_key=key,
            is_auto_generated=True,
            confidence=confidence,
            evidence=item.get("evidence"),
            memory_status=MemoryStatus.PENDING,
        )
        await task.insert()
        created += 1

        staging_id = None
        try:
            provenance = Provenance(
                source_type="meeting",
                source_id=str(meeting.id),
                chunk_id=item.get("chunk_id"),
                llm_model=settings.groq_model,
            )
            entities = {
                "workspace_id": workspace_id,
                "meeting_id": str(meeting.id),
                "task_id": str(task.id),
            }
            if assignee_name:
                entities["assignee"] = str(assignee_name)

            staging_id = await hindsight_service.stage_experience(
                workspace_id=workspace_id,
                content=f"Task: {title}" + (f" assigned to {assignee_name}" if assignee_name else ""),
                provenance=provenance,
                confidence=confidence,
                temporal=temporal,
                entities=entities,
                task_id=str(task.id),
            )
            task.staging_id = staging_id
            await task.save()
        except Exception:
            logger.exception("Failed to stage task experience", extra={"task_id": str(task.id)})

    try:
        promoted = await hindsight_service.auto_retain_high_confidence(workspace_id)
        if promoted:
            for sid in promoted:
                linked = await Task.find_one(Task.staging_id == sid, Task.deleted_at == None)
                if linked:
                    linked.memory_status = MemoryStatus.RETAINED
                    linked.updated_at = datetime.now(timezone.utc)
                    await linked.save()
    except Exception:
        pass

    return created


async def _move_tasks_for_meeting(meeting_id: str) -> int:
    await _init_db()
    from app.integrations.groq import GroqLLMService, GroqUnavailableError
    from app.models.meeting import Meeting
    from app.models.task import Task, TaskStatus

    meeting = await Meeting.get(PydanticObjectId(meeting_id))
    if not meeting:
        return 0

    workspace_id = str(meeting.workspace_id)
    transcript = meeting.full_transcript()
    if not transcript:
        return 0

    tasks = await Task.find(
        Task.workspace_id == PydanticObjectId(workspace_id),
        Task.meeting_id == meeting.id,
        Task.deleted_at == None,
    ).to_list()
    if not tasks:
        return 0

    task_data = [{"task_id": str(t.id), "title": t.title, "status": t.status.value} for t in tasks]
    llm = GroqLLMService()
    try:
        moves = await llm.suggest_status_moves(transcript, task_data)
    except GroqUnavailableError:
        return 0
    except Exception:
        logger.exception("Task status move suggestion failed", extra={"meeting_id": meeting_id})
        return 0

    moved = 0
    for move in moves:
        task_id = move.get("task_id")
        new_status = move.get("new_status")
        evidence = move.get("evidence", "")
        if not task_id or not new_status or not evidence:
            continue
        if evidence not in transcript:
            continue
        task = await Task.get(PydanticObjectId(task_id))
        if not task:
            continue
        try:
            task.status = TaskStatus(new_status)
            task.evidence = evidence
            task.updated_at = datetime.now(timezone.utc)
            await task.save()
            moved += 1
        except ValueError:
            continue
    return moved


@celery_app.task(name="app.workers.tasks.extraction.extract_tasks_pass1", bind=True, max_retries=3)
def extract_tasks_pass1(self, workspace_id: str) -> dict:
    return _run_async(_extract_tasks_pass1(workspace_id))


async def _extract_tasks_pass1(workspace_id: str) -> dict:
    await _init_db()
    from app.models.meeting import Meeting, MeetingStatus

    meetings = await Meeting.find(
        Meeting.workspace_id == PydanticObjectId(workspace_id),
        Meeting.deleted_at == None,
        Meeting.status == MeetingStatus.ENDED,
    ).sort(+Meeting.created_at).to_list()

    created = 0
    for meeting in meetings:
        created += await _extract_tasks_for_meeting(str(meeting.id))
    return {"workspace_id": workspace_id, "created": created}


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
    moved = await _move_tasks_for_meeting(str(meeting.id))
    return {"moved": moved}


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


async def _weekly_reflect() -> dict:
    await _init_db()
    from app.core.config import get_settings
    from app.hindsight.service import hindsight_service
    from app.integrations.groq import GroqLLMService, GroqUnavailableError
    from app.models.hindsight_staging_audit import ReflectLog
    from app.models.workspace import Workspace

    settings = get_settings()
    llm = GroqLLMService()
    workspaces = await Workspace.find(Workspace.deleted_at == None).to_list()
    reflected = 0
    for ws in workspaces:
        workspace_id = str(ws.id)
        try:
            prompt = (
                "Synthesize weekly project state: completed tasks, open blockers, "
                "team velocity, and recurring patterns."
            )
            reflect_result = await hindsight_service.reflect_workspace(
                workspace_id,
                prompt,
                networks=["experience", "world"],
            )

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
                        "type": "weekly_summary",
                        "source_type": "reflect",
                        "source_id": workspace_id,
                        "generated_at": datetime.now(timezone.utc).isoformat(),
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
            experience_texts = [e["text"] for e in experiences if e.get("text")]

            opinion_ids: list[str] = []
            if len(experience_texts) >= 5:
                try:
                    beliefs = await llm.synthesize_beliefs(experience_texts)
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
                            },
                        )
                        opinion_ids.append(str(result.get("id", content[:32])))
                except GroqUnavailableError:
                    pass
                except Exception:
                    logger.exception("Belief synthesis failed", extra={"workspace_id": workspace_id})

            await ReflectLog(
                workspace_id=ws.id,
                opinion_ids=opinion_ids,
                observation_id=observation_id,
                experience_count=len(experience_texts),
                prompt=prompt,
                created_by="system",
            ).insert()
            reflected += 1
        except Exception:
            logger.exception("Weekly reflect failed", extra={"workspace_id": workspace_id})
    return {"reflected": reflected}


async def reflect_workspace_manual(workspace_id: str) -> dict:
    await _init_db()
    from app.core.config import get_settings
    from app.hindsight.service import hindsight_service, HindsightUnavailableError
    from app.integrations.groq import GroqLLMService, GroqUnavailableError as GroqErr
    from app.models.hindsight_staging_audit import ReflectLog
    from app.models.workspace import Workspace

    ws = await Workspace.get(PydanticObjectId(workspace_id))
    if not ws or ws.deleted_at:
        return {"error": "workspace_not_found"}

    settings = get_settings()
    llm = GroqLLMService()
    prompt = (
        "Synthesize project state: blockers, velocity, recurring patterns, and team behaviors."
    )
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
                "type": "manual_summary",
                "source_type": "reflect",
                "source_id": workspace_id,
            },
        )
        observation_id = str(obs.get("id", ""))
    except Exception:
        pass

    experiences = await hindsight_service.recall_with_epistemics(
        workspace_id, "meeting tasks decisions", networks=["experience"], top_k=100
    )
    experience_texts = [e["text"] for e in experiences if e.get("text")]
    opinion_ids: list[str] = []
    if len(experience_texts) >= 5:
        try:
            beliefs = await llm.synthesize_beliefs(experience_texts)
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
                        "llm_model": settings.groq_model,
                    },
                )
                opinion_ids.append(str(result.get("id", content[:32])))
        except GroqErr:
            pass

    await ReflectLog(
        workspace_id=ws.id,
        opinion_ids=opinion_ids,
        observation_id=observation_id,
        experience_count=len(experience_texts),
        prompt=prompt,
        created_by="manual",
    ).insert()

    return {
        "workspace_id": workspace_id,
        "observation_id": observation_id,
        "opinion_ids": opinion_ids,
        "experience_count": len(experience_texts),
    }
