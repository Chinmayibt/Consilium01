from app.models.copilot_conversation import CopilotConversation
from app.models.document import ProjectDocument
from app.models.github_webhook_event import GitHubWebhookEvent
from app.models.meeting import Meeting
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace

ALL_MODELS = [
    User,
    Workspace,
    Meeting,
    Task,
    ProjectDocument,
    GitHubWebhookEvent,
    CopilotConversation,
]

__all__ = [
    "User",
    "Workspace",
    "Meeting",
    "Task",
    "ProjectDocument",
    "GitHubWebhookEvent",
    "CopilotConversation",
    "ALL_MODELS",
]
