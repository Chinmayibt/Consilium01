import asyncio

from celery import Celery
from celery.schedules import crontab

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "consilium",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=["app.workers.tasks.extraction"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    beat_schedule={
        "weekly-reflect": {
            "task": "app.workers.tasks.extraction.weekly_reflect",
            "schedule": crontab(hour=2, minute=0, day_of_week=1),
        },
    },
)


def run_async(coro):
    return asyncio.get_event_loop().run_until_complete(coro)
