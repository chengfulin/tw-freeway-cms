"""時鐘 port（快取 TTL、失敗退避、token 有效期判斷用）；測試以 FakeClock 注入。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Protocol


class Clock(Protocol):
    def now(self) -> datetime:
        """目前時間（含時區）。"""
        ...


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(UTC)


class FakeClock:
    """可手動推進的時鐘；預設起點固定，結果可重現。"""

    def __init__(self, start: datetime | None = None) -> None:
        self._now = start or datetime(2026, 12, 12, 0, 43, tzinfo=UTC)

    def now(self) -> datetime:
        return self._now

    def advance(self, seconds: float) -> None:
        self._now += timedelta(seconds=seconds)

    def set(self, value: datetime) -> None:
        self._now = value
