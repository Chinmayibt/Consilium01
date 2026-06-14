import uuid
from datetime import datetime, timezone

from beanie import PydanticObjectId

from app.hindsight.service import HindsightUnavailableError, hindsight_service
from app.integrations.groq import GroqLLMService
from app.models.copilot_conversation import CopilotConversation, CopilotFeedback, CopilotMessage, CopilotRole
from app.schemas.copilot import (
    CopilotChatRequest,
    CopilotCitation,
    CopilotHistoryResponse,
    CopilotMessageResponse,
)
from app.services.permissions import require_workspace_member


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

        citations = []
        hindsight_recalled = False
        context = ""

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
                context = "\n\n".join(parts)

        try:
            recall = await hindsight_service.recall_context(
                workspace_id, data.message, networks=["world", "experience", "opinion"]
            )
            if recall.get("results"):
                hindsight_recalled = True
                context = "\n".join(
                    r.get("text", str(r)) for r in recall["results"][:5]
                )
                citations = [
                    CopilotCitation(source="hindsight", text=r.get("text", str(r)))
                    for r in recall["results"][:3]
                ]
        except HindsightUnavailableError:
            pass

        history = "\n".join(
            f"{m.role.value}: {m.content}" for m in conv.messages[-5:]
        )
        reply = await self.llm.copilot_reply(data.message, context, history)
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
                        {"user_id": str(user_id), "type": "user_preference", "source": "copilot_feedback"},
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
