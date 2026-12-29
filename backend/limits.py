"""Daily limits, so a public demo cannot run up a large AI bill."""

from __future__ import annotations

import hashlib
import os
import time
from collections import Counter

import httpx

_memory: Counter[str] = Counter()


async def _increment(keys: list[str]) -> list[int]:
    url, token = os.getenv("UPSTASH_REDIS_REST_URL"), os.getenv("UPSTASH_REDIS_REST_TOKEN")
    if url and token:
        commands = [c for key in keys for c in (["INCR", key], ["EXPIRE", key, "90000"])]
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                reply = await client.post(f"{url}/pipeline", headers={"Authorization": f"Bearer {token}"}, json=commands)
            reply.raise_for_status()
            return [int(item["result"]) for item in reply.json()[::2]]
        except (httpx.HTTPError, KeyError, ValueError, TypeError) as error:
            print(f"Redis unavailable, counting in memory: {type(error).__name__}")
    # Each serverless instance has its own memory, so this is only a partial limit.
    if len(_memory) > 10_000:
        _memory.clear()
    _memory.update(keys)
    return [_memory[key] for key in keys]


async def allow_ai_call(ip: str) -> bool:
    day = time.strftime("%Y%m%d", time.gmtime())
    person = hashlib.sha256(f"{day}:{ip}".encode()).hexdigest()[:16]  # the IP itself is not stored
    mine, everyone = await _increment([f"air:{day}:{person}", f"air:{day}:all"])
    return mine <= int(os.getenv("DAILY_LIMIT_PER_USER", "40")) and everyone <= int(os.getenv("DAILY_LIMIT_TOTAL", "500"))
