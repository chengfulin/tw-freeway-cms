"""008 agent 群組的地點查詢（FR-019；data-model §6 PlacesResult）。

以名稱查全部地點（含服務區、轉接道），或以國道＋里程查前後交流道（menu_stops）。取 Datasets 的交流道表（靜態資料，
與 web 群組共用快取）；不碰 HTTP 物件。
"""

from __future__ import annotations

from dataclasses import dataclass

from app.application.datasets import Datasets
from app.domain.models import HighwayId
from app.domain.places import find_places, menu_stops, places_around
from app.domain.query import ByName, PlacesArgs, PlacesQuery, check_places_args, resolve_places_query


@dataclass(frozen=True, slots=True)
class Place:
    highway: HighwayId
    name: str
    km: float


@dataclass(frozen=True, slots=True)
class PlacesResult:
    """places 依國道、里程、名稱排序。"""

    places: tuple[Place, ...]


def lookup_places(places: dict[str, dict[str, float]], query: PlacesQuery) -> PlacesResult:
    """已解析的查詢 → PlacesResult：ByName 查全部地點（find_places），ByKm 查該國道 menu_stops 的前後交流道
    （places_around）。路由與差分測試（tests/differential/test_agent_vs_skill.py）共用此函式。"""
    if isinstance(query, ByName):
        rows = find_places(places, query.text, query.highway)
    else:
        rows = places_around(menu_stops(places.get(query.highway, {})), query.highway, query.km)
    return PlacesResult(places=tuple(Place(highway=h, name=n, km=k) for h, n, k in rows))  # type: ignore[arg-type]


class PlacesService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets

    async def places(self, args: PlacesArgs) -> PlacesResult:
        """檢查參數（QueryError 直接拋出）→ 取靜態資料（交流道表）→ 依名稱或里程查地點。不需要即時資料。

        不需要交流道表的檢查在取數之前，TDX 取數失敗時參數錯誤仍回 400（FR-015）。"""
        check_places_args(args)
        static = await self._ds.static()
        return lookup_places(static.places, resolve_places_query(args, static.places))
