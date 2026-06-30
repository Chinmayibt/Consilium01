from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve backend/.env regardless of process cwd (repo root vs backend/)
_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
_ENV_FILE = _BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Consilium API"
    app_env: str = "development"
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:3000,http://localhost:5173"

    mongodb_uri: str = "mongodb://localhost:27017/consilium"
    mongodb_db_name: str = "consilium"

    redis_url: str = "redis://localhost:6379/0"

    jwt_secret: str = "change-me-in-production"
    jwt_refresh_secret: str = "change-me-refresh-secret"
    jwt_access_expire_minutes: int = 30
    jwt_refresh_expire_days: int = 7
    jwt_algorithm: str = "HS256"

    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3-32b"
    groq_summary_model: str = "openai/gpt-oss-120b"

    hindsight_api_key: str = ""
    hindsight_base_url: str = "https://api.hindsight.vectorize.io"
    hindsight_bank_prefix: str = "consilium"
    hindsight_staging_ttl: int = 300
    hindsight_auto_retain_threshold: float = 0.9

    github_app_id: str = ""
    github_app_private_key: str = ""
    github_webhook_secret: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    github_redirect_uri: str = ""
    frontend_url: str = "http://localhost:5173"
    github_task_key_prefix: str = "MM"
    github_pat: str = ""
    github_require_pr_merge_for_done: bool = True
    github_require_ci_success_for_done: bool = False
    github_ci_workflow_name_allowlist: str = ""

    task_automation_provider: str = "groq"
    task_automation_model: str = "llama-3.3-70b-versatile"
    task_automation_match_threshold: float = 0.78
    task_automation_low_confidence_threshold: float = 0.60
    task_automation_extract_max_tokens: int = 3072
    task_automation_board_sync_max_tokens: int = 2048

    kanban_rag_enabled: bool = True
    kanban_embedding_model: str = "all-MiniLM-L6-v2"
    kanban_rag_chunk_words: int = 250
    kanban_rag_chunk_overlap_words: int = 40
    kanban_rag_top_k: int = 5
    kanban_rag_max_context_chars: int = 12000
    kanban_rag_min_similarity: float = 0.22
    kanban_rag_latest_meeting_score_boost: float = 1.12
    kanban_rag_queries: str = ""
    kanban_rag_fallback_tail_chars: int = 8000
    kanban_rag_board_sync_enabled: bool = True
    kanban_rag_board_max_transcript_chars: int = 10000
    transcript_rag_cache_dir: str = ""

    stale_task_auto_blockers_enabled: bool = True
    stale_task_inactivity_days: int = 3
    stale_task_background_interval_hours: int = 0

    celery_broker_url: str = "redis://localhost:6379/1"
    celery_result_backend: str = "redis://localhost:6379/2"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
