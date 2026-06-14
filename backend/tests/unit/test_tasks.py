import pytest
from httpx import AsyncClient

from app.core.security import generate_task_key
from app.utils.helpers import extract_task_keys, TASK_KEY_PATTERN


def test_task_key_format() -> None:
    key = generate_task_key()
    assert TASK_KEY_PATTERN.match(key)


def test_extract_task_keys() -> None:
    text = "Fixed bug MM-A1B2C3D4 in PR"
    keys = extract_task_keys(text)
    assert "MM-A1B2C3D4" in keys


@pytest.mark.asyncio
async def test_task_crud(client: AsyncClient, auth_headers: dict) -> None:
    ws = await client.post(
        "/api/workspaces",
        json={"name": "Task WS"},
        headers=auth_headers,
    )
    ws_id = ws.json()["id"]

    create = await client.post(
        f"/api/workspaces/{ws_id}/tasks",
        json={"title": "Build API", "description": "Scaffold backend"},
        headers=auth_headers,
    )
    assert create.status_code == 200
    task = create.json()
    assert task["task_key"].startswith("MM-")
    task_id = task["id"]

    move = await client.post(
        f"/api/tasks/{task_id}/move",
        json={"status": "In Progress"},
        headers=auth_headers,
    )
    assert move.status_code == 200
    assert move.json()["status"] == "In Progress"

    comment = await client.post(
        f"/api/tasks/{task_id}/comments",
        json={"text": "Started work"},
        headers=auth_headers,
    )
    assert comment.status_code == 200
    assert len(comment.json()["comments"]) == 1
