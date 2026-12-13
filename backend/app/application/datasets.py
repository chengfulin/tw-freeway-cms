"""四個 TDX 資料集的共用快取（research R-4）：取數＋adapter 解析，結果放進 CachedDataset。

- CMS 靜態、Section、VD 靜態：STATIC_TTL_SEC；CMS 即時：LIVE_TTL_SEC。
- 情境（X-Fixture-Scenario，只在 APP_ENV=test＋fixture 由 Transport 傳入）納入即時資料的快取鍵：
  每個情境一個 CachedDataset（情境集合有界，由 transport 宣告）；未知情境視同未帶。
- 衍生資料（交流道表、折線、高架範圍）依來源物件記憶，來源未更新時不重算。
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.application.cached_dataset import CachedDataset, CacheResult
from app.domain.models import Board, Polyline
from app.domain.places import load_places
from app.domain.polylines import elevated_ranges, load_polylines
from app.infrastructure.clock import Clock
from app.infrastructure.tdx_adapters import LiveData, parse_cms_live, parse_cms_static, parse_sections, parse_vds
from app.infrastructure.tdx_client import TdxTransport


@dataclass(frozen=True, slots=True)
class StaticData:
    boards: dict[str, Board]
    places: dict[str, dict[str, float]]
    lines: tuple[Polyline, ...]
    elevated_ranges: tuple[tuple[float, float], ...]
    fetched_at: datetime  # 三個靜態資料集中最舊的取得時間
    stale_from_cache: bool


class Memo:
    """以輸入物件身分（is）記憶單一結果；來源快取換新物件時才重算。"""

    def __init__(self) -> None:
        self._key: tuple[Any, ...] | None = None
        self._value: Any = None

    def get(self, key: tuple[Any, ...], compute: Callable[[], Any]) -> Any:
        if self._key is None or len(self._key) != len(key) or any(a is not b for a, b in zip(self._key, key,
                                                                                               strict=True)):
            self._value = compute()
            self._key = key
        return self._value


class Datasets:
    def __init__(self, transport: TdxTransport, *, clock: Clock, live_ttl_sec: float, static_ttl_sec: float,
                 backoff_sec: float, scenarios: tuple[str, ...] = ()) -> None:
        self.transport = transport
        self.clock = clock
        self.scenarios = scenarios

        def cached(name: str, ttl: float, fetch) -> CachedDataset:
            return CachedDataset(name, fetch, ttl_sec=ttl, clock=clock, backoff_sec=backoff_sec)

        async def fetch_boards() -> dict[str, Board]:
            return parse_cms_static(await transport.fetch("cms_static"))

        async def fetch_sections():
            return load_places(parse_sections(await transport.fetch("section")))

        async def fetch_vds():
            return parse_vds(await transport.fetch("vd_static"))

        self.cms_static = cached("cms_static", static_ttl_sec, fetch_boards)
        self.section = cached("section", static_ttl_sec, fetch_sections)
        self.vd_static = cached("vd_static", static_ttl_sec, fetch_vds)
        # 即時資料的 fetch 需要看板表；以原始 JSON 快取，解析在取值時依看板表進行（記憶）
        self._live: dict[str | None, CachedDataset[Any]] = {}
        for scn in (None, *scenarios):
            self._live[scn] = cached("cms_live", live_ttl_sec, self._live_fetcher(scn))
        self._lines_memo = Memo()
        self._live_memo: dict[str | None, Memo] = {scn: Memo() for scn in self._live}

    def _live_fetcher(self, scenario: str | None):
        async def fetch() -> Any:
            return await self.transport.fetch("cms_live", scenario)
        return fetch

    def normalize_scenario(self, scenario: str | None) -> str | None:
        return scenario if scenario in self.scenarios else None

    def live_dataset(self, scenario: str | None = None) -> CachedDataset[Any]:
        return self._live[self.normalize_scenario(scenario)]

    # ---------- 取值 ----------

    async def static(self) -> StaticData:
        boards_r, places_r, vds_r = await asyncio.gather(self.cms_static.get(), self.section.get(),
                                                          self.vd_static.get())
        def compute_lines() -> tuple[tuple[Polyline, ...], tuple[tuple[float, float], ...]]:
            ls = load_polylines(vds_r.value, boards_r.value.values())
            return tuple(ls), tuple(elevated_ranges(ls))

        lines, ranges = self._lines_memo.get((boards_r.value, vds_r.value), compute_lines)
        return StaticData(
            boards=boards_r.value, places=places_r.value, lines=lines, elevated_ranges=ranges,
            fetched_at=min(boards_r.fetched_at, places_r.fetched_at, vds_r.fetched_at),
            stale_from_cache=boards_r.stale_from_cache or places_r.stale_from_cache or vds_r.stale_from_cache,
        )

    async def live(self, static: StaticData, scenario: str | None = None) -> tuple[LiveData, CacheResult[Any]]:
        scn = self.normalize_scenario(scenario)
        raw = await self._live[scn].get()
        data = self._live_memo[scn].get((raw.value, static.boards), lambda: parse_cms_live(raw.value, static.boards))
        return data, raw

    async def prewarm(self) -> None:
        """啟動時背景預熱（不阻塞就緒）；失敗只記 log（CachedDataset 內）。"""
        try:
            await self.live(await self.static())
        except Exception:  # noqa: BLE001 — 預熱失敗不影響服務，首請求再試
            pass

    def upstream_status(self) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        for ds in (self.cms_static, self._live[None], self.section, self.vd_static):
            out[ds.name] = {"cached": ds.has_value, "ageSec": ds.age_sec(), "lastError": ds.last_error}
        return out
