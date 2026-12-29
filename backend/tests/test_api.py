import base64

import pytest
from fastapi.testclient import TestClient

import limits
import llm
from main import app

client = TestClient(app)
PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode()


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for name in ("GEMINI_API_KEY", "UPSTASH_REDIS_REST_URL"):
        monkeypatch.delenv(name, raising=False)
    limits._memory.clear()


@pytest.fixture
def ai(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test")

    def set_reply(answers, steps=()):
        async def explain(_):
            return {"answers": answers, "steps": list(steps)}

        monkeypatch.setattr(llm, "explain", explain)

    return set_reply


def solve(problem):
    return client.post("/api/solve", json={"problem": problem})


def test_works_without_a_key():
    assert client.get("/api/health").json() == {"ok": True, "ai": False}
    reply = solve("2x=8").json()
    assert reply["answers"] == ["x = 4"] and reply["status"] == "exact"
    assert client.post("/api/read", json={"image": PNG}).status_code == 503


def test_correct_ai_answer_is_verified(ai):
    ai(["x=4"], [{"explain": "Divide by 2.", "math": "x = 4"}])
    reply = solve("2x=8").json()
    assert reply["status"] == "verified"
    assert reply["steps"][0]["checked"] is True


def test_wrong_ai_answer_is_caught(ai):
    ai(["x=5"], [{"explain": "Guess.", "math": "x = 5"}])
    reply = solve("2x=8").json()
    assert reply["status"] == "mismatch"
    assert reply["answers"] == ["x = 4"]
    assert reply["steps"][0]["checked"] is False


def test_ai_failure_still_gives_the_exact_answer(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test")

    async def fail(_):
        raise llm.LLMError

    monkeypatch.setattr(llm, "explain", fail)
    reply = solve("2x=8").json()
    assert reply["answers"] == ["x = 4"] and reply["status"] == "exact" and reply["message"]


def test_bad_input():
    assert solve("2+").status_code == 422
    assert client.post("/api/read", json={"image": "data:image/png;base64,aGVsbG8="}).status_code == 400
    assert client.post("/api/read", json={"image": "x" * 2_000_000}).status_code == 422


def test_daily_limit(ai, monkeypatch):
    monkeypatch.setenv("DAILY_LIMIT_PER_USER", "1")
    ai(["x=4"])
    assert solve("2x=8").json()["status"] == "verified"
    assert solve("2x=8").json()["status"] == "exact"
