"""008 agent 群組的地點查詢（FR-019；data-model §6 PlacesResult）。

以名稱查全部地點（含服務區、轉接道），或以國道＋里程查前後交流道（menu_stops）。取 Datasets 的交流道表；
不碰 HTTP 物件；目前時間取 Datasets.clock。

Foundational（T021）只有類別骨架；行為由 US5 填入。
"""

from __future__ import annotations

from dataclasses import dataclass

from app.application.datasets import Datasets
from app.domain.models import HighwayId
from app.domain.query import PlacesArgs


@dataclass(frozen=True, slots=True)
class Place:
    highway: HighwayId
    name: str
    km: float


@dataclass(frozen=True, slots=True)
class PlacesResult:
    """places 依國道、里程、名稱排序。"""

    places: tuple[Place, ...]


class PlacesService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets

    async def places(self, args: PlacesArgs) -> PlacesResult:
        """解析參數（QueryError 直接拋出）→ 依名稱或里程查地點。"""
        raise NotImplementedError
