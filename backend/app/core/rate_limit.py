from __future__ import annotations

import time
from collections import defaultdict

from fastapi import HTTPException, Request, status


def client_ip(request: Request) -> str:
    """Return real client IP behind Render/Cloudflare proxies when present."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    return request.client.host if request.client else "unknown"


class InMemoryRateLimiter:
    """Simple sliding-window limiter.

    ponytail: single-process in-memory dict (resets on restart, per-worker ceiling).
    Upgrade to Redis or Cloudflare/Nginx rate limiting if scaling past 1 worker.
    """

    def __init__(self, max_hits: int, window_sec: float) -> None:
        self.max_hits = max_hits
        self.window_sec = window_sec
        self._hits: dict[str, list[float]] = defaultdict(list)

    def _prune(self, now: float) -> None:
        if len(self._hits) <= 500:
            return
        stale = [
            k for k, v in self._hits.items() if not v or now - v[-1] >= self.window_sec
        ]
        for k in stale:
            self._hits.pop(k, None)

    def check(self, key: str, detail: str = "Too many requests. Please try again later.") -> None:
        now = time.monotonic()
        self._prune(now)
        hits = [t for t in self._hits[key] if now - t < self.window_sec]
        if len(hits) >= self.max_hits:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
            )
        hits.append(now)
        self._hits[key] = hits

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        hits = [t for t in self._hits[key] if now - t < self.window_sec]
        self._hits[key] = hits
        return len(hits) >= self.max_hits

    def record(self, key: str) -> None:
        now = time.monotonic()
        self._prune(now)
        hits = [t for t in self._hits[key] if now - t < self.window_sec]
        hits.append(now)
        self._hits[key] = hits

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)

    def clear(self) -> None:
        self._hits.clear()
