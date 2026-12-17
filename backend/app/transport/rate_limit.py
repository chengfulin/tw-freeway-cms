"""簡單速率限制（FR-008、research R-4）：每 IP 每分鐘 RATE_LIMIT_PER_MINUTE 次，只計 /api/ 請求。

- 規則表（008 FR-016、FR-021，research R-8）：rules＝((路徑前綴, limiter), ...)，第一個符合的前綴生效，皆不符則
  不限制。main.py 以 (("/api/agent/", shared), ("/api/", shared)) 讓 agent 與 web 兩群合計同一個每 IP 限額。

- IP（§DEP-7）：只信任 TRUSTED_PROXY_HOPS 層可信代理附加的 X-Forwarded-For 段——取右數第 N 段
  （Cloud Run 前端附加 1 段，N=1；外部 LB → Cloud Run，N=2）。N=0（預設，compose 直連）或段數不足 N
  時用連線 IP；更左邊的段可被用戶端偽造，一律不採用。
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


def client_ip(scope: Scope, trusted_hops: int = 0) -> str:
    if trusted_hops > 0:
        entries: list[str] = []
        for name, value in scope.get("headers", ()):
            if name == b"x-forwarded-for":
                entries += [e.strip() for e in value.decode("latin-1").split(",")]
        if len(entries) >= trusted_hops and entries[-trusted_hops]:
            return entries[-trusted_hops]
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
    def __init__(self, app: ASGIApp, rules: tuple[tuple[str, SlidingWindowLimiter], ...],
                 trusted_proxy_hops: int = 0) -> None:
        self.app, self.rules, self.trusted_proxy_hops = app, tuple(rules), trusted_proxy_hops

    def _limiter_for(self, path: str) -> SlidingWindowLimiter | None:
        return next((lim for prefix, lim in self.rules if path.startswith(prefix)), None)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        limiter = self._limiter_for(scope.get("path", "")) if scope["type"] == "http" else None
        if limiter is None:
            await self.app(scope, receive, send)
            return
        ok, retry_after = limiter.hit(client_ip(scope, self.trusted_proxy_hops))
        if ok:
            await self.app(scope, receive, send)
            return
        resp = error_response(429, "RATE_LIMITED", "請求過於頻繁，請稍後再試", {"retryAfterSec": retry_after},
                              headers={"Retry-After": str(retry_after)})
        await resp(scope, receive, send)
