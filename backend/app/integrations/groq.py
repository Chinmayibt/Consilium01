import json
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class GroqUnavailableError(Exception):
    pass


class GroqLLMService:
    def __init__(self) -> None:
        self.settings = get_settings()

    @property
    def available(self) -> bool:
        return bool(self.settings.groq_api_key)

    async def chat_completion(
        self,
        messages: List[Dict[str, str]],
        model: Optional[str] = None,
        temperature: float = 0.3,
        max_tokens: int = 2048,
    ) -> str:
        if not self.available:
            raise GroqUnavailableError(
                "GROQ_API_KEY is not configured. Set it to enable AI features."
            )
        model = model or self.settings.groq_model
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.settings.groq_api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return data["choices"][0]["message"]["content"]

    async def extract_tasks(self, transcript: str, context: str = "") -> List[Dict[str, Any]]:
        prompt = f"""Extract confirmed task commitments from this meeting transcript.
Return a JSON array of objects with keys: title, description, assignee, status, confidence, evidence, type.
Only include direct assignments or clear request+acceptance. Status must be one of: To Do, In Progress, In Review, Done, Blockers.

Context from memory:
{context}

Transcript:
{transcript}
"""
        raw = await self.chat_completion(
            [
                {"role": "system", "content": "You are a task extraction assistant. Return valid JSON only."},
                {"role": "user", "content": prompt},
            ]
        )
        try:
            start = raw.find("[")
            end = raw.rfind("]") + 1
            if start >= 0 and end > start:
                return json.loads(raw[start:end])
        except json.JSONDecodeError:
            logger.warning("Failed to parse task extraction JSON")
        return []

    async def suggest_status_moves(self, transcript: str, tasks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        prompt = f"""Given the latest meeting transcript and current tasks, suggest status changes.
Return JSON array with: task_id, new_status, evidence (verbatim quote from transcript).
Only suggest changes with clear transcript evidence.

Tasks: {json.dumps(tasks)}
Transcript: {transcript}
"""
        raw = await self.chat_completion(
            [
                {"role": "system", "content": "Return valid JSON only."},
                {"role": "user", "content": prompt},
            ]
        )
        try:
            start = raw.find("[")
            end = raw.rfind("]") + 1
            if start >= 0 and end > start:
                return json.loads(raw[start:end])
        except json.JSONDecodeError:
            logger.warning("Failed to parse status move JSON")
        return []

    async def summarize_meeting(self, transcript: str) -> Dict[str, Any]:
        if not self.available:
            lines = [l.strip() for l in transcript.split("\n") if l.strip()][:5]
            return {
                "summary": "Meeting ended. AI summary unavailable (GROQ_API_KEY not set).",
                "action_items": lines[:3],
                "key_decisions": [],
            }
        prompt = f"""Summarize this meeting transcript. Return JSON with keys:
- summary (string): concise overview
- action_items (array of strings): commitments and tasks with assignees when mentioned
- key_decisions (array of strings): decisions made, blockers discussed, and resolved items

Extract decisions, blockers, commitments, and assignments explicitly.

Transcript:
{transcript[:8000]}
"""
        raw = await self.chat_completion(
            [
                {"role": "system", "content": "Return valid JSON only."},
                {"role": "user", "content": prompt},
            ],
            model=self.settings.groq_summary_model,
        )
        try:
            start = raw.find("{")
            end = raw.rfind("}") + 1
            if start >= 0 and end > start:
                return json.loads(raw[start:end])
        except json.JSONDecodeError:
            pass
        return {"summary": raw, "action_items": [], "key_decisions": []}

    async def copilot_reply(self, message: str, context: str, history: str) -> str:
        if not self.available:
            return (
                "Copilot is running in offline mode. Configure GROQ_API_KEY for AI responses. "
                f"You asked: {message}"
            )
        return await self.chat_completion(
            [
                {
                    "role": "system",
                    "content": (
                        "You are Consilium Copilot, an AI assistant for project meetings and tasks. "
                        f"Workspace context:\n{context}\n\nConversation history:\n{history}"
                    ),
                },
                {"role": "user", "content": message},
            ]
        )
