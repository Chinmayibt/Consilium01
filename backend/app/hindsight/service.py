from typing import Any, Dict, List, Optional

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger
from app.hindsight.budget import BudgetTracker
from app.hindsight.staging import StagingBuffer
from app.utils.helpers import content_hash

logger = get_logger(__name__)


class HindsightUnavailableError(Exception):
    pass


class HindsightService:
    """HTTP client for Hindsight memory API."""

    NETWORK_TYPES = {
        "world": "world",
        "experience": "experience",
        "opinion": "opinion",
        "observation": "observation",
    }

    def __init__(self) -> None:
        self.settings = get_settings()
        self.staging = StagingBuffer()
        self.budget = BudgetTracker()

    @property
    def available(self) -> bool:
        return bool(self.settings.hindsight_api_key)

    def _bank_id(self, workspace_id: str) -> str:
        return f"{self.settings.hindsight_bank_prefix}-{workspace_id}"

    def _headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.settings.hindsight_api_key}",
            "Content-Type": "application/json",
        }

    def _ensure_available(self) -> None:
        if not self.available:
            raise HindsightUnavailableError(
                "HINDSIGHT_API_KEY is not configured. Set it to enable memory features."
            )

    async def _request(
        self, method: str, path: str, json_body: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        self._ensure_available()
        url = f"{self.settings.hindsight_base_url.rstrip('/')}{path}"
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.request(method, url, headers=self._headers(), json=json_body)
            if resp.status_code >= 400:
                logger.error("Hindsight API error %s: %s", resp.status_code, resp.text)
                raise HindsightUnavailableError(
                    f"Hindsight API returned {resp.status_code}: {resp.text[:200]}"
                )
            return resp.json() if resp.content else {}

    async def _retain(
        self,
        workspace_id: str,
        content: str,
        network: str,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        self._ensure_available()
        if not await self.budget.check_and_increment(workspace_id):
            raise HindsightUnavailableError("Hindsight rate limit exceeded for workspace")
        bank_id = self._bank_id(workspace_id)
        body = {
            "items": [
                {
                    "content": content,
                    "metadata": {
                        "network": network,
                        "workspace_id": workspace_id,
                        **(metadata or {}),
                    },
                }
            ]
        }
        return await self._request("POST", f"/v1/banks/{bank_id}/retain", body)

    async def retain_world(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        return await self._retain(workspace_id, content, "world", metadata)

    async def retain_experience(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        h = content_hash(content)
        staged = {
            "hash": h,
            "content": content,
            "metadata": metadata or {},
            "confidence": (metadata or {}).get("confidence", 1.0),
        }
        meeting_id = (metadata or {}).get("meeting_id", "unknown")
        await self.staging.push_experience(workspace_id, str(meeting_id), staged)
        if staged["confidence"] >= 0.9:
            return await self._retain(workspace_id, content, "experience", metadata)
        return {"staged": True, "hash": h}

    async def retain_opinion(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        return await self._retain(workspace_id, content, "opinion", metadata)

    async def retain_observation(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        return await self._retain(workspace_id, content, "observation", metadata)

    async def recall_context(
        self,
        workspace_id: str,
        query: str,
        networks: Optional[List[str]] = None,
        top_k: int = 5,
    ) -> Dict[str, Any]:
        if not self.available:
            return {"results": [], "message": "HINDSIGHT_API_KEY not configured"}
        if not await self.budget.check_and_increment(workspace_id):
            return {"results": [], "message": "Rate limit exceeded"}
        bank_id = self._bank_id(workspace_id)
        body: Dict[str, Any] = {"query": query, "max_tokens": 4096}
        if networks:
            body["types"] = networks
        data = await self._request("POST", f"/v1/banks/{bank_id}/recall", body)
        results = data.get("results", data.get("memories", []))
        return {"results": results[:top_k], "raw": data}

    async def reflect_workspace(
        self,
        workspace_id: str,
        prompt: str,
        networks: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        if not self.available:
            raise HindsightUnavailableError("HINDSIGHT_API_KEY is not configured")
        if not await self.budget.check_and_increment(workspace_id):
            raise HindsightUnavailableError("Hindsight rate limit exceeded")
        bank_id = self._bank_id(workspace_id)
        body: Dict[str, Any] = {"query": prompt, "budget": "mid"}
        if networks:
            body["types"] = networks
        return await self._request("POST", f"/v1/banks/{bank_id}/reflect", body)


hindsight_service = HindsightService()
