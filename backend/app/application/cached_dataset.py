"""共用記憶體快取（FR-008、research R-4）。

- TTL 內回快取；過期時以 asyncio.Lock single-flight，只發一次取數，其餘等待同一結果。
- 取數失敗：有舊快取 → 回舊值並標 stale_from_cache=True；無舊快取 → 拋 UpstreamUnavailable（API 503）。
- 失敗退避：失敗後 backoff_sec 秒內（now − failed_at < backoff_sec）不重試、不進鎖，直接回舊快取。
- 失敗記一行結構化 log（event=tdx_fetch_failed）；last_error 只含例外型別與 HTTP 狀態，不含機密。
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime

from app.infrastructure.clock import Clock

log = logging.getLogger("app.tdx")


class UpstreamUnavailable(Exception):
    """TDX 取數失敗且無任何舊快取（從未取得過）。"""

    def __init__(self, dataset: str) -> None:
        super().__init__(f"上游資料暫時無法取得：{dataset}")
        self.dataset = dataset


@dataclass(frozen=True, slots=True)
class CacheResult[T]:
    value: T
    fetched_at: datetime
    stale_from_cache: bool


def error_summary(exc: BaseException) -> str:
    """不含機密的失敗摘要：只取例外型別與 HTTP 狀態（不取例外訊息，避免夾帶 URL 參數或回應內容）。"""
    status = getattr(exc, "status", None)
    reason = getattr(exc, "reason", None)
    parts = [type(exc).__name__]
    if status is not None:
        parts.append(f"status={status}")
    if isinstance(reason, str) and reason.isidentifier():
        parts.append(f"reason={reason}")
    return " ".join(parts)


class CachedDataset[T]:
    def __init__(self, name: str, fetch: Callable[[], Awaitable[T]], *, ttl_sec: float, clock: Clock,
                 backoff_sec: float) -> None:
        self.name = name
        self._fetch = fetch
        self._ttl = ttl_sec
        self._clock = clock
        self._backoff = backoff_sec
        self._lock = asyncio.Lock()
        self._value: T | None = None
        self._has_value = False
        self.fetched_at: datetime | None = None
        self.failed_at: datetime | None = None
        self.last_error: str | None = None

    # ---------- 查詢 ----------

    @property
    def has_value(self) -> bool:
        return self._has_value

    def age_sec(self) -> int | None:
        if self.fetched_at is None:
            return None
        return int((self._clock.now() - self.fetched_at).total_seconds())

    def _fresh(self, now: datetime) -> bool:
        return self._has_value and self.fetched_at is not None and (now - self.fetched_at).total_seconds() < self._ttl

    def _in_backoff(self, now: datetime) -> bool:
        return self.failed_at is not None and (now - self.failed_at).total_seconds() < self._backoff

    def _stale(self) -> CacheResult[T]:
        if not self._has_value or self.fetched_at is None:
            raise UpstreamUnavailable(self.name)
        return CacheResult(self._value, self.fetched_at, True)  # type: ignore[arg-type]

    # ---------- 取值 ----------

    async def get(self) -> CacheResult[T]:
        now = self._clock.now()
        if self._fresh(now):
            return CacheResult(self._value, self.fetched_at, False)  # type: ignore[arg-type]
        if self._in_backoff(now):
            return self._stale()
        async with self._lock:
            now = self._clock.now()
            if self._fresh(now):  # 等鎖期間已由他人取得
                return CacheResult(self._value, self.fetched_at, False)  # type: ignore[arg-type]
            if self._in_backoff(now):  # 等鎖期間他人取數失敗
                return self._stale()
            started = time.perf_counter()
            try:
                value = await self._fetch()
            except Exception as exc:  # noqa: BLE001 — 任何取數／解析失敗都沿用舊快取
                self.failed_at = self._clock.now()
                self.last_error = error_summary(exc)
                log.warning(
                    "TDX 取數失敗",
                    extra={"fields": {
                        "event": "tdx_fetch_failed",
                        "dataset": self.name,
                        "http_status": getattr(exc, "status", None),
                        "error": self.last_error,
                        "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                        "served_stale_cache": self._has_value,
                    }},
                )
                return self._stale()
            self._value = value
            self._has_value = True
            self.fetched_at = self._clock.now()
            self.failed_at = None
            self.last_error = None
            return CacheResult(value, self.fetched_at, False)
