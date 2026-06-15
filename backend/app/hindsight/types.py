from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional, Union


class Network(str, Enum):
    WORLD = "world"
    EXPERIENCE = "experience"
    OPINION = "opinion"
    OBSERVATION = "observation"


class ConfidenceLevel(float, Enum):
    CERTAIN = 0.95
    HIGH = 0.85
    MEDIUM = 0.65
    LOW = 0.40
    UNCERTAIN = 0.20


NETWORK_WEIGHTS: Dict[str, float] = {
    Network.WORLD.value: 1.0,
    Network.EXPERIENCE.value: 0.8,
    Network.OBSERVATION.value: 0.7,
    Network.OPINION.value: 0.6,
}


@dataclass
class Provenance:
    source_type: str
    source_id: str
    chunk_id: Optional[int] = None
    llm_model: Optional[str] = None
    human_validated: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class TemporalBounds:
    tau_start: str
    tau_end: Optional[str] = None
    tau_modified: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {k: v for k, v in asdict(self).items() if v is not None}


def confidence_to_level(value: float) -> ConfidenceLevel:
    if value >= 0.9:
        return ConfidenceLevel.CERTAIN
    if value >= 0.8:
        return ConfidenceLevel.HIGH
    if value >= 0.6:
        return ConfidenceLevel.MEDIUM
    if value >= 0.35:
        return ConfidenceLevel.LOW
    return ConfidenceLevel.UNCERTAIN


def uncertainty_band(confidence: float) -> str:
    if confidence >= 0.85:
        return "high"
    if confidence >= 0.65:
        return "moderate"
    if confidence >= 0.40:
        return "low"
    return "very_low"


def normalize_confidence(value: Union[float, int, str, None]) -> float:
    if isinstance(value, (int, float)):
        return max(0.0, min(1.0, float(value)))
    if isinstance(value, str):
        try:
            return max(0.0, min(1.0, float(value)))
        except ValueError:
            return 0.5
    return 0.5


def build_retain_metadata(
    workspace_id: str,
    network: Network,
    confidence: float,
    provenance: Optional[Provenance] = None,
    temporal: Optional[TemporalBounds] = None,
    entities: Optional[Dict[str, str]] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    meta: Dict[str, Any] = {
        "network": network.value,
        "workspace_id": workspace_id,
        "confidence": confidence,
    }
    if provenance:
        meta["provenance"] = provenance.to_dict()
    if temporal:
        meta["temporal"] = temporal.to_dict()
    if entities:
        meta["entities"] = entities
    if extra:
        meta.update(extra)
    return meta


def parse_recall_result(raw: Dict[str, Any]) -> Dict[str, Any]:
    metadata = raw.get("metadata") or {}
    if not isinstance(metadata, dict):
        metadata = {}

    text = (
        raw.get("text")
        or raw.get("content")
        or raw.get("memory")
        or raw.get("summary")
        or str(raw)
    )
    network = (
        raw.get("network")
        or metadata.get("network")
        or metadata.get("type")
        or Network.EXPERIENCE.value
    )
    confidence = normalize_confidence(
        raw.get("confidence") or metadata.get("confidence")
    )

    return {
        "id": raw.get("id") or raw.get("memory_id"),
        "text": text,
        "network": str(network).lower(),
        "confidence": confidence,
        "metadata": metadata,
        "raw": raw,
    }


def compute_epistemic_weight(result: Dict[str, Any]) -> float:
    network = str(result.get("network", Network.EXPERIENCE.value)).lower()
    confidence = normalize_confidence(result.get("confidence"))
    weight = NETWORK_WEIGHTS.get(network, 0.5)
    return confidence * weight


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
