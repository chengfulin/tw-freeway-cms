"""交流道與里程主資料（FR-002、FR-054；research R-7）。

國道與方向為固定對照（FR-001），交流道來自 Section（依里程排序；輸出只列出入口點，排除服務區等，spec 偏離 D-14），
elevatedRanges 由國 1 高架折線推得（不寫死）。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.application.datasets import Datasets
from app.domain.models import DEC_DIR, HIGHWAYS, INC_DIR, Direction, HighwayId
from app.domain.places import is_menu_interchange
from app.infrastructure.tdx_adapters import TAIPEI

# 方向顯示順序同 Prototype HW.dirs：國 2 [東向, 西向]，其餘 [北向, 南向]
DIRECTIONS: dict[str, tuple[Direction, Direction]] = {"1": ("N", "S"), "2": ("E", "W"), "3": ("N", "S"),
                                                      "5": ("N", "S")}


@dataclass(frozen=True, slots=True)
class HighwayInfo:
    id: HighwayId
    label: str
    short_label: str
    directions: tuple[Direction, Direction]
    inc_direction: Direction
    min_km: float
    max_km: float
    interchanges: tuple[tuple[str, float], ...]
    elevated_ranges: tuple[tuple[float, float], ...]


@dataclass(frozen=True, slots=True)
class MasterData:
    generated_at: datetime
    highways: tuple[HighwayInfo, ...]


class MasterDataService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets

    async def highways(self) -> MasterData:
        static = await self._ds.static()
        out = []
        for h in HIGHWAYS:
            all_ics = sorted(static.places.get(h, {}).items(), key=lambda kv: (kv[1], kv[0]))
            kms = [km for _, km in all_ics]  # 里程範圍依全量交流道，不受選單過濾影響
            ics = tuple((n, km) for n, km in all_ics if is_menu_interchange(n))
            assert set(DIRECTIONS[h]) == {INC_DIR[h], DEC_DIR[h]}
            out.append(HighwayInfo(
                id=h, label=f"國道 {h} 號", short_label=f"國 {h}", directions=DIRECTIONS[h], inc_direction=INC_DIR[h],
                min_km=min(kms, default=0.0), max_km=max(kms, default=0.0), interchanges=ics,
                elevated_ranges=static.elevated_ranges if h == "1" else (),
            ))
        return MasterData(generated_at=static.fetched_at.astimezone(TAIPEI), highways=tuple(out))
