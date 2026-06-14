from typing import Optional

from pydantic import BaseModel


class GitHubConnectRequest(BaseModel):
    installation_id: str = "local-dev"
    repo: str


class GitHubStatusResponse(BaseModel):
    connected: bool
    repo: Optional[str] = None
    installation_id: Optional[str] = None
    webhook_url: Optional[str] = None
    last_event: Optional[str] = None


class GitHubValidateResponse(BaseModel):
    task_id: str
    task_key: str
    meeting_claim: Optional[str] = None
    git_evidence: dict
    confidence: Optional[float] = None
    status: str
