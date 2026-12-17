"""008 agent 群組的路段路況（FR-009～FR-014；data-model §6；research R-5、R-7）。

取 Datasets 的快取資料，自行呼叫 make_message 與 domain.conditions.segment_events，以來源物件身分記憶
（沿用 Memo）整份快照的分段事件與候選訊息；每次查詢只做範圍、方向篩選與排序。web 的 StatusService 不改，
兩者共用 Datasets（同一份取數與快取）。不碰 HTTP 物件；目前時間取 Datasets.clock。

"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.application.datasets import Datasets, Memo, StaticData
from app.domain.conditions import RoadMessage, SegmentEvent, SnapshotConditions, segment_events, select_conditions
from app.domain.events import make_message
from app.domain.places import near_places
from app.domain.query import ConditionsArgs, ResolvedQuery, resolve_conditions
from app.infrastructure.tdx_adapters import TAIPEI, LiveData


@dataclass(frozen=True, slots=True)
class ConditionsResult:
    """data-model §6：query＋near 對應契約 query；data_time、stale 對應 data；events、messages 同名。"""

    query: ResolvedQuery
    near: tuple[str, ...]
    data_time: datetime
    stale: bool
    events: tuple[SegmentEvent, ...]
    messages: tuple[RoadMessage, ...]


def snapshot_conditions(live: LiveData, static: StaticData) -> SnapshotConditions:
    """即時資料 → 看板訊息（與 web 的 status_service.interpret_live 同一個 make_message 呼叫）→ 分段事件與候選訊息。"""
    msgs = [
        m for r in live.records
        if (m := make_message(r.board, r.text, r.type, static.places, static.elevated_ranges)) is not None
    ]
    return segment_events(msgs, static.places)


def query_near(places: dict[str, dict[str, float]], query: ResolvedQuery) -> tuple[str, ...]:
    """query.near：起迄各自最近的交流道，順序同 query.km，相同時 1 個（FR-008）。"""
    return tuple(n for n in near_places(places.get(query.highway, {}), query.lo, query.hi) if n is not None)


class ConditionsService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets
        self._memo = Memo()

    async def conditions(self, args: ConditionsArgs) -> ConditionsResult:
        """解析參數（QueryError 直接拋出）→ 取快取資料 → 分段事件（記憶）→ 篩選與排序。

        先取靜態資料（名稱與國道範圍需要交流道表）並解析參數，參數有誤時不取即時資料。分段事件以（即時資料、
        交流道表、高架範圍）物件身分記憶（research R-7），每次查詢只篩選與排序。data_time 為即時資料時間，
        沒有時為取數時間（Asia/Taipei）。stale 暫為 False，US4 實作 FR-014 的判定。"""
        static = await self._ds.static()
        query = resolve_conditions(args, static.places)
        live, raw = await self._ds.live(static)
        snapshot = self._memo.get((live, static.places, static.elevated_ranges),
                                  lambda: snapshot_conditions(live, static))
        events, messages = select_conditions(snapshot, query)
        return ConditionsResult(
            query=query, near=query_near(static.places, query),
            data_time=live.data_time or raw.fetched_at.astimezone(TAIPEI),
            stale=False,  # US4（FR-014）
            events=tuple(events), messages=tuple(messages),
        )
