"""簡單速率限制（FR-008、research R-4）：每 IP 每分鐘 RATE_LIMIT_PER_MINUTE 次，只計 /api/ 請求。

- IP：X-Forwarded-For 最右一段（Cloud Run 前端附加；最左段可被用戶端偽造），無此標頭時用連線 IP。
- 記憶體滑動視窗；limiter key 以 LRU 最多保留 10,000 個，超過淘汰最久未用者。
- 超過回 429 RATE_LIMITED（統一錯誤格式）＋Retry-After。
"""

from __future__ import annotations

import math
import time
from collections import OrderedDict, deque
from collections.abc import Callable

from starlette.types import ASGIApp, Receive, Scope, Send

from app.transport.errors import error_response

WINDOW_SEC = 60.0
MAX_KEYS = 10_000


def client_ip(scope: Scope) -> str:
    for name, value in scope.get("headers", ()):
        if name == b"x-forwarded-for":
            last = value.decode("latin-1").split(",")[-1].strip()
            if last:
                return last
    client = scope.get("client")
    return client[0] if client else "unknown"


class SlidingWindowLimiter:
    def __init__(self, limit: int, *, window_sec: float = WINDOW_SEC, max_keys: int = MAX_KEYS,
                 now: Callable[[], float] = time.monotonic) -> None:
        self.limit, self.window, self.max_keys, self._now = limit, window_sec, max_keys, now
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()

    def __len__(self) -> int:
        return len(self._hits)

    def __contains__(self, key: object) -> bool:
        return key in self._hits

    def hit(self, key: str) -> tuple[bool, int]:
        """記一次請求；回傳 (是否放行, 被擋時建議 Retry-After 秒數)。"""
        now = self._now()
        q = self._hits.get(key)
        if q is None:
            q = self._hits[key] = deque()
            while len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)
        else:
            self._hits.move_to_end(key)
        while q and now - q[0] >= self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False, max(1, math.ceil(self.window - (now - q[0])))
        q.append(now)
        return True, 0


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp, limiter: SlidingWindowLimiter) -> None:
        self.app, self.limiter = app, limiter

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope.get("path", "").startswith("/api/"):
            await self.app(scope, receive, send)
            return
        ok, retry_after = self.limiter.hit(client_ip(scope))
        if ok:
            await self.app(scope, receive, send)
            return
        resp = error_response(429, "RATE_LIMITED", "請求過於頻繁，請稍後再試", {"retryAfterSec": retry_after},
                              headers={"Retry-After": str(retry_after)})
        await resp(scope, receive, send)
