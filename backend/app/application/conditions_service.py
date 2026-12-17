"""008 agent 群組的路段路況（FR-009～FR-014；data-model §6；research R-5、R-7）。

取 Datasets 的快取資料，自行呼叫 make_message 與 domain.conditions.segment_events，以來源物件身分記憶
（沿用 Memo）整份快照的分段事件與候選訊息；每次查詢只做範圍、方向篩選與排序。web 的 StatusService 不改，
兩者共用 Datasets（同一份取數與快取）。不碰 HTTP 物件；目前時間取 Datasets.clock。

Foundational（T021）只有類別骨架；行為由 US1（取數與選取，stale=False）、US4（stale 判定）填入。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.application.datasets import Datasets
from app.domain.conditions import RoadMessage, SegmentEvent
from app.domain.query import ConditionsArgs, ResolvedQuery


@dataclass(frozen=True, slots=True)
class ConditionsResult:
    """data-model §6：query＋near 對應契約 query；data_time、stale 對應 data；events、messages 同名。"""

    query: ResolvedQuery
    near: tuple[str, ...]
    data_time: datetime
    stale: bool
    events: tuple[SegmentEvent, ...]
    messages: tuple[RoadMessage, ...]


class ConditionsService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets

    async def conditions(self, args: ConditionsArgs) -> ConditionsResult:
        """解析參數（QueryError 直接拋出）→ 取快取資料 → 分段事件（記憶）→ 篩選與排序。"""
        raise NotImplementedError
