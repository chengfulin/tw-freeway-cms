"""008 agent 群組的路段路況（data-model §5；FR-009～FR-013）。

- segment_events：一個即時快照的全部分段事件（未篩選）與非事件訊息的候選；由 ConditionsService 依來源物件身分記憶。
  分段事件由 events.event_candidates → events.merge_contiguous（只依範圍相接合併，FR-010）產生，沒有 id、摘要。
- select_conditions：每次查詢只做國道、方向、範圍篩選與排序。

Foundational（T016）只有型別與簽章；行為由 US1（T032、T033）填入。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.domain.models import BoardMessage, Category, Direction, Level
from app.domain.query import ResolvedQuery


@dataclass(frozen=True, slots=True)
class SegmentEvent:
    """一段連續里程上的同類狀況（契約 ConditionEvent）。

    km_from／km_to 依行進方向排序；near 為起迄各自最近的交流道（相同時 1 個）；boards 為不重複看板數；
    texts 依（範圍長度遞減、起點遞增、訊息順序）排序、去重、取前 5（research R-6）。"""

    category: Category
    direction: Direction | None
    level: Level
    km_from: float
    km_to: float
    near: tuple[str, ...]
    boards: int
    texts: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class RoadMessage:
    """沒有成為事件的五類訊息（契約 ConditionMessage；FR-013）。

    board_km 為同（類別、看板方向、原文）且通過篩選的看板里程（不重複、依查詢方向排序）；place_km 為判讀國道＝
    本國道且判得出時的較小端里程；about_road 為判讀國道為 None 時的道路名稱（如「台61」）。"""

    category: Category
    direction: Direction | None
    text: str
    board_km: tuple[float, ...]
    place_km: float | None
    about_road: str | None


@dataclass(frozen=True, slots=True)
class SnapshotConditions:
    """一個即時快照的分段事件（未篩選）與非事件訊息候選（記憶單位）。

    events：國道 → 該國道的分段事件；messages：類別屬五類、非事件候選、非別條國道的看板訊息。"""

    events: Mapping[str, tuple[SegmentEvent, ...]]
    messages: tuple[BoardMessage, ...]


def segment_events(msgs: Sequence[BoardMessage], places: dict[str, dict[str, float]]) -> SnapshotConditions:
    """全部看板訊息 → 分段事件與非事件訊息候選（未依查詢篩選）。"""
    raise NotImplementedError


def select_conditions(snapshot: SnapshotConditions, places: dict[str, dict[str, float]],
                      query: ResolvedQuery) -> tuple[list[SegmentEvent], list[RoadMessage]]:
    """依查詢的國道、方向與範圍篩選並排序（data-model §5 select_conditions）。"""
    raise NotImplementedError
