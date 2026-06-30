import uuid
from datetime import datetime, timezone

from beanie import PydanticObjectId
from fastapi import HTTPException

from app.core.logging import get_logger
from app.hindsight.service import HindsightUnavailableError, hindsight_service
from app.integrations.groq import GroqLLMService
from app.models.copilot_conversation import CopilotConversation, CopilotFeedback, CopilotMessage, CopilotRole
from app.schemas.copilot import (
    CopilotChatRequest,
    CopilotCitation,
    CopilotHistoryResponse,
    CopilotMessageResponse,
)
from app.services.permissions import require_workspace_member, require_workspace_lead

logger = get_logger(__name__)

PREFERENCE_KEYWORDS = ("prioritize", "prefer", "should i", "recommend", "suggest", "who should")

KANBAN_REFRESH_KEYWORDS = (
    "refresh tasks",
    "sync kanban",
    "extract tasks",
    "update board",
    "update kanban",
    "sync tasks from meetings",
    "refresh kanban",
)


def _wants_kanban_refresh(message: str) -> bool:
    lower = message.lower()
    return any(k in lower for k in KANBAN_REFRESH_KEYWORDS)


def _networks_for_query(message: str) -> list[str]:
    lower = message.lower()
    if any(k in lower for k in PREFERENCE_KEYWORDS):
        return ["world", "experience", "opinion"]
    return ["world", "experience"]


class CopilotService:
    def __init__(self) -> None:
        self.llm = GroqLLMService()

    async def chat(
        self, workspace_id: str, user_id: PydanticObjectId, data: CopilotChatRequest
    ) -> CopilotMessageResponse:
        await require_workspace_member(workspace_id, user_id)
        conv = await CopilotConversation.find_one(
            CopilotConversation.workspace_id == PydanticObjectId(workspace_id),
            CopilotConversation.user_id == user_id,
            CopilotConversation.deleted_at == None,
        )
        if not conv:
            conv = CopilotConversation(
                workspace_id=PydanticObjectId(workspace_id),
                user_id=user_id,
                created_by=str(user_id),
            )
            await conv.insert()

        conv.messages.append(
            CopilotMessage(role=CopilotRole.USER, content=data.message)
        )

        kanban_refresh: dict | None = None
        if _wants_kanban_refresh(data.message):
            try:
                await require_workspace_lead(workspace_id, user_id)
                from app.services.kanban_automation import rebuild_kanban_for_workspace

                kanban_refresh = await rebuild_kanban_for_workspace(workspace_id, fresh=False)
            except HTTPException:
                pass
            except Exception:
                logger.exception("Copilot kanban refresh failed", extra={"workspace_id": workspace_id})

        citations: list[CopilotCitation] = []
        hindsight_recalled = False
        context_parts: list[str] = []

        if data.meeting_id:
            from app.models.meeting import Meeting
            meeting = await Meeting.get(PydanticObjectId(data.meeting_id))
            if meeting and not meeting.deleted_at and str(meeting.workspace_id) == workspace_id:
                parts = [f"Meeting: {meeting.title}"]
                transcript = meeting.full_transcript()
                if transcript:
                    parts.append(f"Transcript:\n{transcript[:6000]}")
                if meeting.summary:
                    parts.append(f"Summary: {meeting.summary}")
                if meeting.key_decisions:
                    parts.append(f"Key decisions: {'; '.join(meeting.key_decisions)}")
                if meeting.action_items:
                    parts.append(f"Action items: {'; '.join(meeting.action_items)}")
                context_parts.append("\n\n".join(parts))

        epistemic_block = ""
        try:
            networks = _networks_for_query(data.message)
            recalled = await hindsight_service.recall_with_epistemics(
                workspace_id, data.message, networks=networks, top_k=5
            )
            if recalled:
                hindsight_recalled = True
                epistemic_lines = [
                    f"[{r['network']} | confidence:{r['confidence']:.2f} | weight:{r['epistemic_weight']:.2f}] {r['text']}"
                    for r in recalled
                ]
                epistemic_block = "Memory recall (weight by network and confidence):\n" + "\n".join(epistemic_lines)
                context_parts.append(epistemic_block)
                citations = [
                    CopilotCitation(
                        source="hindsight",
                        text=r["text"],
                        network=r.get("network"),
                        confidence=r.get("confidence"),
                        uncertainty_band=r.get("uncertainty_band"),
                    )
                    for r in recalled[:3]
                ]
        except HindsightUnavailableError:
            pass

        context = "\n\n".join(context_parts)
        epistemic_instructions = (
            "When answering, cite network type and confidence. "
            "State uncertainty when confidence is below 0.65."
            if hindsight_recalled
            else ""
        )

        history = "\n".join(
            f"{m.role.value}: {m.content}" for m in conv.messages[-5:]
        )
        reply = await self.llm.copilot_reply(
            data.message, context, history, epistemic_instructions=epistemic_instructions
        )
        if kanban_refresh:
            created = int(kanban_refresh.get("created") or 0)
            updated = int(kanban_refresh.get("updated") or 0)
            meetings = int(kanban_refresh.get("meetings") or 0)
            refresh_line = (
                f"\n\nRefreshed Kanban: {created} created, {updated} updated from {meetings} meeting(s)."
            )
            reply = f"{reply.rstrip()}{refresh_line}"
        msg_id = str(uuid.uuid4())
        conv.messages.append(
            CopilotMessage(
                role=CopilotRole.ASSISTANT,
                content=reply,
                hindsight_recalled=hindsight_recalled,
                message_id=msg_id,
            )
        )
        conv.updated_at = datetime.now(timezone.utc)
        await conv.save()

        return CopilotMessageResponse(
            message_id=msg_id,
            role="assistant",
            content=reply,
            citations=citations,
            hindsight_recalled=hindsight_recalled,
            timestamp=datetime.now(timezone.utc),
            kanban_refresh=kanban_refresh,
        )

    async def feedback(
        self, workspace_id: str, user_id: PydanticObjectId, message_id: str, feedback: str
    ) -> None:
        await require_workspace_member(workspace_id, user_id)
        conv = await CopilotConversation.find_one(
            CopilotConversation.workspace_id == PydanticObjectId(workspace_id),
            CopilotConversation.user_id == user_id,
            CopilotConversation.deleted_at == None,
        )
        if not conv:
            return
        fb = CopilotFeedback.UP if feedback == "up" else CopilotFeedback.DOWN
        for m in conv.messages:
            if m.message_id == message_id:
                m.feedback = fb
                try:
                    await hindsight_service.retain_opinion(
                        workspace_id,
                        f"Copilot feedback {feedback} on: {m.content[:200]}",
                        {
                            "user_id": str(user_id),
                            "type": "user_preference",
                            "source": "copilot_feedback",
                            "confidence": 0.85 if feedback == "up" else 0.4,
                        },
                    )
                except HindsightUnavailableError:
                    pass
                break
        conv.updated_at = datetime.now(timezone.utc)
        await conv.save()

    async def history(self, workspace_id: str, user_id: PydanticObjectId) -> CopilotHistoryResponse:
        await require_workspace_member(workspace_id, user_id)
        conv = await CopilotConversation.find_one(
            CopilotConversation.workspace_id == PydanticObjectId(workspace_id),
            CopilotConversation.user_id == user_id,
            CopilotConversation.deleted_at == None,
        )
        if not conv:
            return CopilotHistoryResponse(messages=[], total=0)
        messages = [
            CopilotMessageResponse(
                message_id=m.message_id or str(i),
                role=m.role.value,
                content=m.content,
                hindsight_recalled=m.hindsight_recalled,
                timestamp=m.timestamp,
            )
            for i, m in enumerate(conv.messages)
        ]
        return CopilotHistoryResponse(messages=messages, total=len(messages))


copilot_service = CopilotService()
