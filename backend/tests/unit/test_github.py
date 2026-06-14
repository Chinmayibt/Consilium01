import hashlib
import hmac
import json

import pytest
from httpx import AsyncClient

from app.integrations.github_app import parse_task_key_from_payload, verify_github_signature


def test_github_signature_verification() -> None:
    secret = "test-secret"
    payload = b'{"action": "closed"}'
    sig = "sha256=" + hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()
    assert verify_github_signature(payload, sig, secret)
    assert not verify_github_signature(payload, "sha256=bad", secret)


def test_parse_task_key() -> None:
    payload = {"pull_request": {"title": "Fix MM-ABCD1234", "body": ""}}
    assert parse_task_key_from_payload(payload) == "MM-ABCD1234"


@pytest.mark.asyncio
async def test_github_webhook_no_signature(client: AsyncClient) -> None:
    payload = {
        "action": "closed",
        "pull_request": {"merged": True, "title": "MM-TEST1234", "number": 1, "html_url": "http://pr"},
        "repository": {"full_name": "org/repo"},
    }
    resp = await client.post(
        "/github/webhook",
        content=json.dumps(payload),
        headers={
            "Content-Type": "application/json",
            "X-GitHub-Event": "pull_request",
            "X-GitHub-Delivery": "test-delivery-1",
        },
    )
    assert resp.status_code == 200
