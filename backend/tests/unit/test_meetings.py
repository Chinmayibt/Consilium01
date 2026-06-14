import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_meeting_lifecycle(client: AsyncClient, auth_headers: dict) -> None:
    ws = await client.post(
        "/api/workspaces",
        json={"name": "Meeting WS"},
        headers=auth_headers,
    )
    ws_id = ws.json()["id"]

    create = await client.post(
        f"/api/workspaces/{ws_id}/meetings",
        json={
            "title": "Sprint Planning",
            "platform": "jitsi",
            "generate_link": True,
        },
        headers=auth_headers,
    )
    assert create.status_code == 200
    body = create.json()
    meeting_id = body["id"]
    assert body["status"] == "scheduled"
    assert body["meeting_url"] is not None
    assert "meet.jit.si/consilium-" in body["meeting_url"]

    start = await client.post(f"/api/meetings/{meeting_id}/start", headers=auth_headers)
    assert start.status_code == 200
    assert start.json()["status"] == "ready"
    assert start.json()["started_at"] is None

    stop = await client.post(f"/api/meetings/{meeting_id}/stop", headers=auth_headers)
    assert stop.status_code == 200
    assert stop.json()["status"] == "ended"

    summary = await client.get(f"/api/meetings/{meeting_id}/summary", headers=auth_headers)
    assert summary.status_code == 200


@pytest.mark.asyncio
async def test_meeting_custom_link(client: AsyncClient, auth_headers: dict) -> None:
    ws = await client.post("/api/workspaces", json={"name": "Link WS"}, headers=auth_headers)
    ws_id = ws.json()["id"]

    create = await client.post(
        f"/api/workspaces/{ws_id}/meetings",
        json={
            "title": "Zoom Call",
            "platform": "zoom",
            "video_link": "https://zoom.us/j/123456",
            "generate_link": False,
        },
        headers=auth_headers,
    )
    assert create.status_code == 200
    assert create.json()["meeting_url"] == "https://zoom.us/j/123456"
    assert create.json()["platform"] == "zoom"


@pytest.mark.asyncio
async def test_attendance_join_leave(client: AsyncClient, auth_headers: dict) -> None:
    ws = await client.post("/api/workspaces", json={"name": "Att WS"}, headers=auth_headers)
    ws_id = ws.json()["id"]
    create = await client.post(
        f"/api/workspaces/{ws_id}/meetings",
        json={"title": "Standup"},
        headers=auth_headers,
    )
    meeting_id = create.json()["id"]

    join = await client.post(f"/api/meetings/{meeting_id}/attendance/join", headers=auth_headers)
    assert join.status_code == 200
    assert len(join.json()["attendees"]) >= 1

    leave = await client.post(f"/api/meetings/{meeting_id}/attendance/leave", headers=auth_headers)
    assert leave.status_code == 200
    attendees = leave.json()["attendees"]
    assert len(attendees) >= 1
    assert attendees[0]["leave_time"] is not None


@pytest.mark.asyncio
async def test_transcript_chunk_speaker(client: AsyncClient, auth_headers: dict) -> None:
    ws = await client.post("/api/workspaces", json={"name": "Transcript WS"}, headers=auth_headers)
    ws_id = ws.json()["id"]
    create = await client.post(
        f"/api/workspaces/{ws_id}/meetings",
        json={"title": "Speaker test"},
        headers=auth_headers,
    )
    meeting_id = create.json()["id"]
    await client.post(f"/api/meetings/{meeting_id}/start", headers=auth_headers)

    from app.services.meeting_service import meeting_service

    chunk, _ = await meeting_service.append_transcript_chunk(
        meeting_id,
        {"text": "Hello team", "speaker": "Test User"},
    )
    assert chunk.speaker == "Test User"

    transcript = await client.get(f"/api/meetings/{meeting_id}/transcript", headers=auth_headers)
    assert transcript.status_code == 200
    items = transcript.json()["items"]
    assert len(items) == 1
    assert items[0]["speaker"] == "Test User"
