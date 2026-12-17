"""008 agent 群組的路段路況（data-model §5；FR-009～FR-013）。

- segment_events：一個即時快照的全部分段事件（未篩選）與非事件訊息的候選；由 ConditionsService 依來源物件身分記憶。
  分段事件由 events.event_candidates → events.merge_contiguous（只依範圍相接合併，FR-010）產生，沒有 id、摘要。
- select_conditions：每次查詢只做國道、方向、範圍篩選與排序。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.domain.events import event_candidates, is_event_candidate, merge_contiguous
from app.domain.models import DEC_DIR, EVENT_CATEGORIES, BoardMessage, Category, Direction, Level
from app.domain.places import near_places
from app.domain.query import ResolvedQuery

MAX_TEXTS = 5  # FR-011：一件事件最多附幾則不同的原文（規格常數）
_RANK = {c: i for i, c in enumerate(EVENT_CATEGORIES)}  # FR-012：事故、障礙、壅塞、施工、天候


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

    events：國道 → 該國道的分段事件；messages：看板國道 → 該國道看板上類別屬五類、非事件候選、非別條國道的
    看板訊息。兩者皆維持產生順序（事件為 merge_contiguous 的輸出順序，訊息為看板訊息的出現順序），
    select_conditions 的排序遇同鍵時依此順序（FR-012）。依看板國道分開存放，查詢只掃該國道。"""

    events: Mapping[str, tuple[SegmentEvent, ...]]
    messages: Mapping[str, tuple[BoardMessage, ...]]


def _span(msg: BoardMessage) -> tuple[float, float]:
    w = msg.where
    assert w is not None and w.km_from is not None and w.km_to is not None  # 事件候選必有里程
    lo, hi = sorted((w.km_from, w.km_to))
    return lo, hi


def segment_events(msgs: Sequence[BoardMessage], places: dict[str, dict[str, float]]) -> SnapshotConditions:
    """全部看板訊息 → 分段事件與非事件訊息候選（未依查詢篩選；FR-010、FR-011，research R-5、R-6）。

    事件：event_candidates → merge_contiguous（只依範圍重疊或端點相接合併，判讀與候選條件與 web 同一份），
    每組成為一件；direction、level、km_from／km_to（已依行進方向）取該組的值；near 為起迄各自最近的交流道
    （相同時 1 個）；boards 為成員看板 id 的不重複數；texts 為成員依（範圍長度遞減、起點遞增、訊息順序）排序、
    去重、取前 MAX_TEXTS 則。"""
    events: dict[str, list[SegmentEvent]] = {}
    for g in merge_contiguous(event_candidates(msgs)):
        members = sorted(g.members, key=lambda i: (-(_span(msgs[i])[1] - _span(msgs[i])[0]), *_span(msgs[i]), i))
        texts = tuple(dict.fromkeys(msgs[i].text for i in members))[:MAX_TEXTS]
        near = tuple(n for n in near_places(places.get(g.highway, {}), g.km_from, g.km_to) if n is not None)
        events.setdefault(g.highway, []).append(SegmentEvent(
            category=g.category, direction=g.direction, level=g.level,  # type: ignore[arg-type]
            km_from=g.km_from, km_to=g.km_to, near=near,
            boards=len({msgs[i].board.id for i in members}), texts=texts,
        ))
    messages: dict[str, list[BoardMessage]] = {}
    for m in msgs:
        if (m.category in EVENT_CATEGORIES and m.where is not None and not m.where.other_highway
                and not is_event_candidate(m)):
            messages.setdefault(m.board.highway, []).append(m)
    return SnapshotConditions(events={hw: tuple(v) for hw, v in events.items()},
                              messages={hw: tuple(v) for hw, v in messages.items()})


def _in_dirs(direction: Direction | None, directions: tuple[Direction, ...]) -> bool:
    """方向為 None（雙向、判不出或看板無方向資料）一律視為相符（FR-009、FR-013）。"""
    return direction is None or direction in directions


def select_conditions(snapshot: SnapshotConditions,
                      query: ResolvedQuery) -> tuple[list[SegmentEvent], list[RoadMessage]]:
    """依查詢的國道、方向與範圍篩選並排序（data-model §5 select_conditions；FR-009、FR-012、FR-013）。

    - 事件：國道相同、方向為 None 或在 query.directions、[min, max] 與 [lo, hi] 有交集（端點含入）。
    - 訊息：逐則篩選（看板方向為 None 或在 query.directions；文字判得出本國道里程時以 [較小端, 較大端]、
      否則以看板里程與 [lo, hi] 判斷交集），通過者才依（類別、看板方向、原文）併為一筆；place_km、about_road
      取該筆第一則通過的訊息；board_km 為通過者看板里程（不重複）。
    - 排序：類別序，再依里程（directions 只有遞減方向時由大到小，其餘由小到大）；事件用 km_from，訊息用第一個
      board_km；board_km 內部同一順序；同鍵維持產生順序（sorted 為穩定排序）。"""
    hw, lo, hi = query.highway, query.lo, query.hi
    sign = -1 if query.directions == (DEC_DIR[hw],) else 1

    events = [e for e in snapshot.events.get(hw, ())
              if _in_dirs(e.direction, query.directions) and min(e.km_from, e.km_to) <= hi
              and max(e.km_from, e.km_to) >= lo]
    events.sort(key=lambda e: (_RANK[e.category], sign * e.km_from))

    grouped: dict[tuple[str, Direction | None, str], dict] = {}
    for m in snapshot.messages.get(hw, ()):
        b, w = m.board, m.where
        assert w is not None  # 候選訊息必有 where（segment_events 已篩）
        if not _in_dirs(b.direction, query.directions):
            continue
        known = w.highway == b.highway and w.km_from is not None and w.km_to is not None
        a, z = sorted((w.km_from, w.km_to)) if known else (b.km, b.km)  # type: ignore[type-var]
        if a > hi or z < lo:
            continue
        g = grouped.setdefault((m.category, b.direction, m.text), {
            "category": m.category, "direction": b.direction, "text": m.text, "board_km": [],
            "place_km": a if known else None, "about_road": w.road_label if w.highway is None else None,
        })
        if b.km not in g["board_km"]:
            g["board_km"].append(b.km)
    messages = [RoadMessage(category=g["category"], direction=g["direction"], text=g["text"],
                            board_km=tuple(sorted(g["board_km"], key=lambda km: sign * km)),
                            place_km=g["place_km"], about_road=g["about_road"])
                for g in grouped.values()]
    messages.sort(key=lambda r: (_RANK[r.category], sign * r.board_km[0]))
    return events, messages
