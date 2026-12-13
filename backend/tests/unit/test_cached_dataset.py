"""T026（FR-008、research R-4）：CachedDataset 的 TTL、single-flight、失敗沿用與退避。"""

from __future__ import annotations

import asyncio

import pytest

from app.application.cached_dataset import CachedDataset, UpstreamUnavailable
from app.infrastructure.clock import FakeClock


class Upstream:
    """可設定成功值／失敗的取數替身；記錄呼叫次數。"""

    def __init__(self) -> None:
        self.calls = 0
        self.value = "v1"
        self.error: Exception | None = None
        self.gate: asyncio.Event | None = None

    async def __call__(self) -> str:
        self.calls += 1
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return self.value


class FakeTdxError(Exception):
    def __init__(self, status: int | None) -> None:
        super().__init__(f"boom Bearer SECRET-TOKEN client_secret=SECRET-KEY status={status}")
        self.status = status


def make(up: Upstream, clock: FakeClock, *, ttl: float = 60, backoff: float = 20) -> CachedDataset[str]:
    return CachedDataset("cms_live", up, ttl_sec=ttl, clock=clock, backoff_sec=backoff)


async def test_returns_cache_within_ttl() -> None:
    up, clock = Upstream(), FakeClock()
    ds = make(up, clock)
    r1 = await ds.get()
    up.value = "v2"
    clock.advance(59)
    r2 = await ds.get()
    assert (r1.value, r2.value, up.calls) == ("v1", "v1", 1)
    assert not r2.stale_from_cache
    clock.advance(1)  # 到期
    r3 = await ds.get()
    assert (r3.value, up.calls) == ("v2", 2)
    assert r3.fetched_at == clock.now()


async def test_single_flight_on_expiry() -> None:
    up, clock = Upstream(), FakeClock()
    ds = make(up, clock)
    await ds.get()
    clock.advance(61)
    up.value, up.gate = "v2", asyncio.Event()
    tasks = [asyncio.create_task(ds.get()) for _ in range(20)]
    await asyncio.sleep(0)
    up.gate.set()
    results = await asyncio.gather(*tasks)
    assert up.calls == 2  # 初次 1＋過期後 1
    assert {r.value for r in results} == {"v2"}


async def test_single_flight_on_cold_start() -> None:
    up, clock = Upstream(), FakeClock()
    up.gate = asyncio.Event()
    ds = make(up, clock)
    tasks = [asyncio.create_task(ds.get()) for _ in range(10)]
    await asyncio.sleep(0)
    up.gate.set()
    await asyncio.gather(*tasks)
    assert up.calls == 1


async def test_failure_returns_stale_cache() -> None:
    up, clock = Upstream(), FakeClock()
    ds = make(up, clock)
    first = await ds.get()
    clock.advance(61)
    up.error = FakeTdxError(503)
    r = await ds.get()
    assert r.value == "v1"
    assert r.stale_from_cache is True
    assert r.fetched_at == first.fetched_at
    assert ds.failed_at == clock.now()


async def test_failure_without_cache_raises() -> None:
    up, clock = Upstream(), FakeClock()
    up.error = FakeTdxError(500)
    ds = make(up, clock)
    with pytest.raises(UpstreamUnavailable):
        await ds.get()
    assert not ds.has_value


async def test_concurrent_waiters_share_failure() -> None:
    up, clock = Upstream(), FakeClock()
    await (ds := make(up, clock)).get()
    clock.advance(61)
    up.error, up.gate = FakeTdxError(502), asyncio.Event()
    tasks = [asyncio.create_task(ds.get()) for _ in range(10)]
    await asyncio.sleep(0)
    up.gate.set()
    results = await asyncio.gather(*tasks)
    assert up.calls == 2
    assert all(r.stale_from_cache for r in results)


@pytest.mark.parametrize("backoff", [5.0, 33.0])
async def test_backoff_skips_retry(backoff: float) -> None:
    """以非預設退避秒數注入：now − failed_at < backoff 不重試、直接回舊快取；屆滿後再試。"""
    up, clock = Upstream(), FakeClock()
    ds = make(up, clock, backoff=backoff)
    await ds.get()
    clock.advance(61)
    up.error = FakeTdxError(429)
    await ds.get()
    assert up.calls == 2
    clock.advance(backoff - 0.5)
    r = await ds.get()
    assert r.stale_from_cache and up.calls == 2  # 退避中：不打上游
    up.error = None
    up.value = "v3"
    clock.advance(0.5)  # now − failed_at == backoff → 可重試
    r = await ds.get()
    assert (r.value, r.stale_from_cache, up.calls) == ("v3", False, 3)
    assert ds.failed_at is None and ds.last_error is None


async def test_backoff_without_cache_raises_without_calling() -> None:
    up, clock = Upstream(), FakeClock()
    up.error = FakeTdxError(500)
    ds = make(up, clock, backoff=20)
    with pytest.raises(UpstreamUnavailable):
        await ds.get()
    clock.advance(10)
    with pytest.raises(UpstreamUnavailable):
        await ds.get()
    assert up.calls == 1


async def test_last_error_has_no_secrets() -> None:
    up, clock = Upstream(), FakeClock()
    up.error = FakeTdxError(401)
    ds = make(up, clock)
    with pytest.raises(UpstreamUnavailable):
        await ds.get()
    assert ds.last_error is not None
    assert "401" in ds.last_error
    for leaked in ("SECRET-TOKEN", "SECRET-KEY", "Bearer", "client_secret"):
        assert leaked not in ds.last_error


async def test_age_sec() -> None:
    up, clock = Upstream(), FakeClock()
    ds = make(up, clock)
    assert ds.age_sec() is None
    await ds.get()
    clock.advance(42)
    assert ds.age_sec() == 42
