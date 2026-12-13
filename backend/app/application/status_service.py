"""某國道（兩個方向）的事件與其他看板訊息（FR-004～FR-006、FR-009；research R-5）。

看板訊息 → domain.events.make_message（傳入交流道表與國 1 高架範圍，D-5 j 才生效）→ build_status 合併；
結果依來源快取物件記憶（全使用者共用），再以國道切片回應。
"""

from __future__ import annotations

from dataclasses import dataclass

from app.application.datasets import Datasets, Memo, StaticData
from app.domain.events import build_status, make_message
from app.domain.models import Event, HighwayId, LiveSnapshot, OtherMessage
from app.infrastructure.tdx_adapters import TAIPEI, LiveData


@dataclass(frozen=True, slots=True)
class HighwayStatus:
    highway: HighwayId
    snapshot: LiveSnapshot


def interpret_live(live: LiveData, static: StaticData) -> tuple[list[Event], list[OtherMessage]]:
    msgs = [
        m for r in live.records
        if (m := make_message(r.board, r.text, r.type, static.places, static.elevated_ranges)) is not None
    ]
    return build_status(msgs, static.places)


class StatusService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets
        self._memo: dict[str | None, Memo] = {}

    async def status(self, highway: HighwayId, scenario: str | None = None) -> HighwayStatus:
        static = await self._ds.static()
        live, raw = await self._ds.live(static, scenario)
        memo = self._memo.setdefault(self._ds.normalize_scenario(scenario), Memo())
        events, messages = memo.get((live, static.places, static.elevated_ranges),
                                    lambda: interpret_live(live, static))
        data_time = live.data_time or raw.fetched_at.astimezone(TAIPEI)
        snap = LiveSnapshot(
            data_time=data_time,
            fetched_at=raw.fetched_at,
            stale_from_cache=raw.stale_from_cache or static.stale_from_cache,
            events=tuple(e for e in events if e.highway == highway),
            messages=tuple(m for m in messages if m.highway == highway),
        )
        return HighwayStatus(highway=highway, snapshot=snap)
