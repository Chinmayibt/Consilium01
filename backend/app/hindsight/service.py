from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Union

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger
from app.hindsight.budget import BudgetTracker
from app.hindsight.staging import StagingBuffer
from app.hindsight.types import (
    ConfidenceLevel,
    Network,
    Provenance,
    TemporalBounds,
    build_retain_metadata,
    compute_epistemic_weight,
    normalize_confidence,
    parse_recall_result,
    uncertainty_band,
    utc_now_iso,
)
from app.utils.helpers import content_hash

logger = get_logger(__name__)


class HindsightUnavailableError(Exception):
    pass


class HindsightService:
    """HTTP client for Hindsight memory API with epistemic staging."""

    NETWORK_TYPES = {n.value: n.value for n in Network}

    def __init__(self) -> None:
        self.settings = get_settings()
        self.staging = StagingBuffer()
        self.budget = BudgetTracker()

    @property
    def available(self) -> bool:
        return bool(self.settings.hindsight_api_key)

    @property
    def auto_retain_threshold(self) -> float:
        return self.settings.hindsight_auto_retain_threshold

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
        meta = {"network": network, "workspace_id": workspace_id, **(metadata or {})}
        body = {
            "items": [
                {
                    "content": content,
                    "metadata": meta,
                }
            ]
        }
        return await self._request("POST", f"/v1/banks/{bank_id}/retain", body)

    async def stage_experience(
        self,
        workspace_id: str,
        content: str,
        provenance: Provenance,
        confidence: Union[ConfidenceLevel, float],
        temporal: TemporalBounds,
        entities: Dict[str, str],
        task_id: Optional[str] = None,
    ) -> str:
        conf_value = confidence.value if isinstance(confidence, ConfidenceLevel) else float(confidence)
        candidate = {
            "content": content,
            "network": Network.EXPERIENCE.value,
            "confidence": conf_value,
            "provenance": provenance.to_dict(),
            "temporal": temporal.to_dict(),
            "entities": {**entities, "workspace_id": workspace_id},
            "task_id": task_id,
            "hash": content_hash(content),
        }
        return await self.staging.push_candidate(candidate)

    async def approve_staged(self, staging_id: str) -> bool:
        candidate = await self.staging.pop(staging_id)
        if not candidate:
            return False
        workspace_id = (candidate.get("entities") or {}).get("workspace_id")
        if not workspace_id:
            return False
        metadata = build_retain_metadata(
            workspace_id=workspace_id,
            network=Network(candidate.get("network", Network.EXPERIENCE.value)),
            confidence=normalize_confidence(candidate.get("confidence")),
            provenance=Provenance(**candidate["provenance"]) if candidate.get("provenance") else None,
            temporal=TemporalBounds(**candidate["temporal"]) if candidate.get("temporal") else None,
            entities=candidate.get("entities"),
            extra={
                "task_id": candidate.get("task_id"),
                "human_validated": True,
                "staging_id": staging_id,
            },
        )
        if candidate.get("provenance"):
            metadata["provenance"]["human_validated"] = True
        await self._retain(
            workspace_id,
            candidate["content"],
            candidate.get("network", Network.EXPERIENCE.value),
            metadata,
        )
        return True

    async def reject_staged(self, staging_id: str, reason: str = "") -> bool:
        candidate = await self.staging.pop(staging_id)
        return candidate is not None

    async def auto_retain_high_confidence(
        self, workspace_id: str, threshold: Optional[float] = None
    ) -> List[str]:
        threshold = threshold if threshold is not None else self.auto_retain_threshold
        promoted: List[str] = []
        for candidate in await self.staging.get_workspace_queue(workspace_id):
            if normalize_confidence(candidate.get("confidence")) >= threshold:
                sid = candidate["staging_id"]
                if await self.approve_staged(sid):
                    promoted.append(sid)
        return promoted

    async def retain_world(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        meta = build_retain_metadata(
            workspace_id=workspace_id,
            network=Network.WORLD,
            confidence=normalize_confidence((metadata or {}).get("confidence", ConfidenceLevel.CERTAIN.value)),
            provenance=Provenance(
                source_type=(metadata or {}).get("source_type", "document"),
                source_id=str((metadata or {}).get("source_document_id", workspace_id)),
                human_validated=True,
            ),
            temporal=TemporalBounds(tau_start=utc_now_iso()),
            extra=metadata or {},
        )
        return await self._retain(workspace_id, content, Network.WORLD.value, meta)

    async def retain_experience(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        meta = metadata or {}
        confidence = normalize_confidence(meta.get("confidence", ConfidenceLevel.MEDIUM.value))
        meeting_id = str(meta.get("meeting_id", "unknown"))
        provenance = Provenance(
            source_type=meta.get("source_type", "meeting"),
            source_id=meeting_id,
            chunk_id=meta.get("chunk_id"),
            llm_model=meta.get("llm_model"),
            human_validated=meta.get("human_validated", False),
        )
        temporal = TemporalBounds(
            tau_start=meta.get("tau_start", utc_now_iso()),
            tau_end=meta.get("tau_end"),
        )
        entities = {
            k: str(v)
            for k, v in meta.items()
            if k in ("meeting_id", "task_id", "assignee") and v
        }
        entities["workspace_id"] = workspace_id
        entities["meeting_id"] = meeting_id

        staging_id = await self.stage_experience(
            workspace_id=workspace_id,
            content=content,
            provenance=provenance,
            confidence=confidence,
            temporal=temporal,
            entities=entities,
            task_id=str(meta.get("task_id")) if meta.get("task_id") else None,
        )

        if confidence >= self.auto_retain_threshold:
            await self.approve_staged(staging_id)
            return {"staged": False, "retained": True, "staging_id": staging_id}

        return {"staged": True, "retained": False, "staging_id": staging_id, "hash": content_hash(content)}

    async def retain_opinion(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        meta = metadata or {}
        full_meta = build_retain_metadata(
            workspace_id=workspace_id,
            network=Network.OPINION,
            confidence=normalize_confidence(meta.get("confidence", ConfidenceLevel.MEDIUM.value)),
            provenance=Provenance(
                source_type=meta.get("source_type", "reflection"),
                source_id=str(meta.get("source_id", workspace_id)),
                llm_model=meta.get("llm_model"),
            ),
            temporal=TemporalBounds(tau_start=utc_now_iso()),
            entities={k: str(v) for k, v in meta.items() if k in ("workspace_id", "user_id", "type")},
            extra=meta,
        )
        return await self._retain(workspace_id, content, Network.OPINION.value, full_meta)

    async def retain_observation(
        self, workspace_id: str, content: str, metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        meta = metadata or {}
        full_meta = build_retain_metadata(
            workspace_id=workspace_id,
            network=Network.OBSERVATION,
            confidence=normalize_confidence(meta.get("confidence", ConfidenceLevel.HIGH.value)),
            provenance=Provenance(
                source_type=meta.get("source_type", "reflect"),
                source_id=str(meta.get("source_id", workspace_id)),
                llm_model=meta.get("llm_model"),
            ),
            temporal=TemporalBounds(tau_start=utc_now_iso()),
            extra=meta,
        )
        return await self._retain(workspace_id, content, Network.OBSERVATION.value, full_meta)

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

    async def recall_with_epistemics(
        self,
        workspace_id: str,
        query: str,
        networks: Optional[List[str]] = None,
        top_k: int = 5,
    ) -> List[Dict[str, Any]]:
        """Recall and re-rank by epistemic weight (confidence × network).

        Hindsight /recall performs multi-modal fusion server-side; this method
        applies client-side epistemic re-ranking, not RRF.
        """
        recall = await self.recall_context(workspace_id, query, networks=networks, top_k=top_k)
        if recall.get("message") and not recall.get("results"):
            return []

        parsed = [parse_recall_result(r if isinstance(r, dict) else {"text": str(r)}) for r in recall.get("results", [])]
        for item in parsed:
            item["epistemic_weight"] = compute_epistemic_weight(item)
            item["uncertainty_band"] = uncertainty_band(item["confidence"])

        parsed.sort(key=lambda x: x["epistemic_weight"], reverse=True)
        return parsed[:top_k]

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

    @staticmethod
    def experience_key(item: dict) -> str:
        """Stable key for an experience (id, memory_id, or content hash)."""
        return str(
            item.get("id")
            or item.get("memory_id")
            or content_hash(item.get("text", ""))
        )

    async def get_reflected_keys(self, workspace_id: str) -> set[str]:
        """Union of experience keys already processed by reflect for this workspace."""
        from beanie import PydanticObjectId  # pyright: ignore[reportMissingImports]

        from app.models.hindsight_staging_audit import ReflectLog

        logs = await ReflectLog.find(
            ReflectLog.workspace_id == PydanticObjectId(workspace_id)
        ).to_list()
        keys: set[str] = set()
        for log in logs:
            for key in log.reflected_experience_keys or []:
                keys.add(key)
        return keys

    def filter_unreflected(self, experiences: list, reflected_keys: set) -> list:
        """Return experiences not yet reflected."""
        return [e for e in experiences if self.experience_key(e) not in reflected_keys]


hindsight_service = HindsightService()
