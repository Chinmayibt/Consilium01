from datetime import datetime
from typing import List, Optional

from beanie import Document, PydanticObjectId
from pydantic import Field

from app.models.base import AuditMixin, utcnow


class HindsightStagingAudit(Document, AuditMixin):
    workspace_id: PydanticObjectId
    staging_id: str
    action: str  # approve | reject
    actor_id: PydanticObjectId
    reason: str = ""
    task_id: Optional[PydanticObjectId] = None
    content_preview: str = ""

    class Settings:
        name = "hindsight_staging_audit"


class ReflectLog(Document, AuditMixin):
    workspace_id: PydanticObjectId
    opinion_ids: List[str] = Field(default_factory=list)
    observation_id: Optional[str] = None
    experience_count: int = 0
    reflected_experience_keys: List[str] = Field(default_factory=list)
    generated_at: datetime = Field(default_factory=utcnow)
    prompt: str = ""

    class Settings:
        name = "reflect_logs"
