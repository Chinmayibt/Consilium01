from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field

from app.schemas.common import ORMBase


class DocumentResponse(ORMBase):
    id: str
    workspace_id: str
    name: str
    type: str
    file_size: int
    mime_type: str
    hindsight_retained: bool = False
    uploaded_by: str
    created_at: datetime
    updated_at: datetime
