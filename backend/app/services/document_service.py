import io
from datetime import datetime, timezone
from typing import List, Optional

from beanie import PydanticObjectId
from fastapi import HTTPException, UploadFile, status
from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from app.core.database import get_db
from app.hindsight.service import hindsight_service
from app.models.document import DocumentType, ProjectDocument
from app.schemas import DocumentResponse
from app.services.permissions import require_workspace_lead, require_workspace_member


def _doc_response(doc: ProjectDocument) -> DocumentResponse:
    return DocumentResponse(
        id=str(doc.id),
        workspace_id=str(doc.workspace_id),
        name=doc.name,
        type=doc.type.value,
        file_size=doc.file_size,
        mime_type=doc.mime_type,
        hindsight_retained=doc.hindsight_retained,
        uploaded_by=str(doc.uploaded_by),
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


class DocumentService:
    async def upload(
        self,
        workspace_id: str,
        user_id: PydanticObjectId,
        file: UploadFile,
        doc_type: str = "other",
    ) -> DocumentResponse:
        await require_workspace_member(workspace_id, user_id)
        content = await file.read()
        db = get_db()
        bucket = AsyncIOMotorGridFSBucket(db)
        file_id = await bucket.upload_from_stream(
            file.filename or "document",
            io.BytesIO(content),
            metadata={"workspace_id": workspace_id, "mime_type": file.content_type},
        )
        extracted = ""
        if file.content_type and "text" in file.content_type:
            extracted = content.decode("utf-8", errors="ignore")[:50000]
        dtype = DocumentType.OTHER
        try:
            dtype = DocumentType(doc_type)
        except ValueError:
            pass
        doc = ProjectDocument(
            workspace_id=PydanticObjectId(workspace_id),
            name=file.filename or "document",
            type=dtype,
            file_id=str(file_id),
            file_size=len(content),
            mime_type=file.content_type or "application/octet-stream",
            extracted_text=extracted or None,
            uploaded_by=user_id,
            created_by=str(user_id),
        )
        await doc.insert()
        if extracted:
            try:
                await hindsight_service.retain_world(
                    workspace_id,
                    extracted[:2000],
                    {"source_document_id": str(doc.id), "type": dtype.value},
                )
                doc.hindsight_retained = True
                await doc.save()
            except Exception:
                pass
        return _doc_response(doc)

    async def list(self, workspace_id: str, user_id: PydanticObjectId) -> List[DocumentResponse]:
        await require_workspace_member(workspace_id, user_id)
        docs = await ProjectDocument.find(
            ProjectDocument.workspace_id == PydanticObjectId(workspace_id),
            ProjectDocument.deleted_at == None,
        ).to_list()
        return [_doc_response(d) for d in docs]

    async def get(self, document_id: str, user_id: PydanticObjectId) -> tuple[ProjectDocument, bytes]:
        doc = await self._get_doc(document_id)
        await require_workspace_member(str(doc.workspace_id), user_id)
        db = get_db()
        bucket = AsyncIOMotorGridFSBucket(db)
        stream = await bucket.open_download_stream(PydanticObjectId(doc.file_id))
        content = await stream.read()
        return doc, content

    async def delete(self, document_id: str, user_id: PydanticObjectId) -> None:
        doc = await self._get_doc(document_id)
        await require_workspace_lead(str(doc.workspace_id), user_id)
        doc.soft_delete()
        doc.updated_at = datetime.now(timezone.utc)
        await doc.save()

    async def _get_doc(self, document_id: str) -> ProjectDocument:
        doc = await ProjectDocument.get(PydanticObjectId(document_id))
        if not doc or doc.deleted_at:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Document not found")
        return doc


document_service = DocumentService()
