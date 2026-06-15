from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class StagingItemResponse(BaseModel):
    staging_id: str
    content: str
    network: str = "experience"
    confidence: float
    provenance: dict = Field(default_factory=dict)
    temporal: Optional[dict] = None
    entities: dict = Field(default_factory=dict)
    task_id: Optional[str] = None
    task_title: Optional[str] = None
    task_evidence: Optional[str] = None
    staged_at: Optional[str] = None


class StagingQueueResponse(BaseModel):
    items: List[StagingItemResponse]
    total: int


class StagingRejectRequest(BaseModel):
    reason: str = ""


class ReflectResponse(BaseModel):
    workspace_id: str
    observation_id: Optional[str] = None
    opinion_ids: List[str] = Field(default_factory=list)
    experience_count: int = 0
    message: str = "Reflect completed"
