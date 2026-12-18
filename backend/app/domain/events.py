"""看板訊息 → 事件與其他看板訊息（FR-005、FR-006；移植舊 load_live 的訊息判讀與 build_events 的合併）。

與舊檔的差異（spec 偏離 D-5、D-6）：
- 五類皆判讀位置，天候判得出里程者成為事件（D-5 c）。
- 成為事件須：category ∈ 五類 ∧ where.highway＝看板所在國道 ∧ km_from 非 None ∧ ¬other_highway（D-5 e）
  ∧ (¬place_only（D-5 d）∨ 出口事件：命中單一「出口」（place_kind＝exit）且
  〔004 R-01：壅塞類且全文含「壅塞」〕或〔006 R-05：事故類且去除「二次事故」後全文仍含「事故」〕)。
  全文為 msg.text（含字首類型標籤，如「交通事故」「交通壅塞」）。
- 其他看板訊息只出五類且非別條國道；旅行時間與宣導不出（D-6）。
- 006 R-04：看板靜態高架旗標推定（原文未寫層別、未寫道路、看板為高架 → 高架）由 make_message 套用：
  國 1 看板且有高架段（elevatedRanges）時，事件里程區間須與高架段重疊才套用，不重疊者層別為 None；
  沒有高架段資料或非國 1 看板沿用舊檔（推定高架）。層別來源記於 Where.level_source。
- D-5 j：國 1 看板訊息層別來源為「無」（原文未寫層別、也未經看板旗標推定）、事件里程區間與高架段重疊者判為平面。
  旗標推定的高架不改成平面（006 R-04）。同一則「國1…」訊息（寫了道路，不套旗標）在平面與高架看板上判讀結果相同，
  不因合併鍵含 level 而拆成兩筆。
- D-5 k：事件 km_from／km_to 依行進方向排序（北／西向遞減，南／東向與方向不明（雙向）遞增；data-model）。
- 002 CR-03：同類型、同國道、同方向、同層別且涵蓋同一交流道區間（places.sections_of）的訊息合併為一筆，
  單點事件也參與（舊檔單點不併入範圍事件）；範圍重疊（舊檔規則）仍合併。事件 id 以下游端交流道區間為錨點，
  不含里程，範圍伸縮不換 id。stops=None 走舊檔規則（_merge_legacy），只供舊工具差異比對測試使用。
"""

from __future__ import annotations

import dataclasses
import hashlib
from collections.abc import Hashable, Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.domain.classify import classify
from app.domain.interpret import interpret
from app.domain.mileage import norm_text
from app.domain.models import (
    DEC_DIR,
    EVENT_CATEGORIES,
    Board,
    BoardMessage,
    Event,
    Level,
    OtherMessage,
    Segment,
    Source,
    Where,
)
from app.domain.places import menu_stops, near_places, section_label, sections_of
from app.domain.summarize import summarize


def make_message(board: Board, raw_text: str | None, type_: str | None,
                 places: dict[str, dict[str, float]],
                 elevated_ranges: Sequence[tuple[float, float]] = ()) -> BoardMessage | None:
    """一則看板原文 → BoardMessage；正規化後為空字串時回 None。五類訊息附判讀位置（D-5 c）。

    elevated_ranges 為國 1 高架段里程範圍（polylines.elevated_ranges）；給定時套用 006 R-04 的高架段重疊條件
    與 D-5 j 平面推定。看板旗標推定先於平面推定（apply_board_level → infer_surface）。
    """
    text = norm_text(raw_text)
    if not text:
        return None
    category = classify(text, type_)
    where = interpret(text, board, places) if category in EVENT_CATEGORIES else None
    if where is not None:
        where = apply_board_level(board, where, elevated_ranges)
        if infer_surface(board, where, elevated_ranges):
            where = dataclasses.replace(where, level="surface")
    return BoardMessage(board=board, text=text, category=category, where=where)


def _overlaps(where: Where, elevated_ranges: Sequence[tuple[float, float]]) -> bool:
    """里程區間與任一高架段重疊（端點含入）；里程判不出為 False。"""
    if where.km_from is None or where.km_to is None:
        return False
    lo, hi = sorted((where.km_from, where.km_to))
    return any(lo <= r_hi and hi >= r_lo for r_lo, r_hi in elevated_ranges)


def apply_board_level(board: Board, where: Where, elevated_ranges: Sequence[tuple[float, float]]) -> Where:
    """006 R-04：看板靜態高架旗標推定（移植舊 interpret 的「高架看板、無國道前綴 → 高架」）。

    原文未寫層別（level_source＝none）、未寫道路、看板為高架時（無前綴即以看板國道為準，
    沿用舊檔 same_road 在方向不符覆寫 highway 前判定）：
    國 1 看板且有高架段資料、里程判得出 → 與高架段重疊才判高架，不重疊層別維持 None；
    其餘（沒有高架段資料、非國 1、里程判不出）沿用舊檔推定高架。套用者層別來源記為 board。
    """
    if where.level_source != "none" or where.road_in_text or not board.elevated:
        return where
    if board.highway == "1" and elevated_ranges and where.km_from is not None \
            and not _overlaps(where, elevated_ranges):
        return where
    return dataclasses.replace(where, level="elevated", level_source="board")


def infer_surface(board: Board, where: Where, elevated_ranges: Sequence[tuple[float, float]]) -> bool:
    """D-5 j：國 1 看板、判讀為國 1、層別來源為「無」、里程區間與任一高架段重疊（端點含入）→ 平面。

    層別來源為「無」＝原文未寫層別、也未經看板旗標推定（006 R-04：旗標推定的高架不改成平面）。
    寫了道路的訊息不套旗標，故不看看板是否高架，同一則「國1…」訊息在平面／高架看板上判讀相同、不拆成兩筆事件。
    """
    if board.highway != "1" or where.highway != "1" or where.level_source != "none" or where.level is not None:
        return False
    return _overlaps(where, elevated_ranges)


def travel_order(direction: str | None, lo: float, hi: float) -> tuple[float, float]:
    """D-5 k：依行進方向排出 (km_from, km_to)；北／西向遞減，其餘（含 None＝雙向）遞增。"""
    lo, hi = sorted((lo, hi))
    return (hi, lo) if direction in DEC_DIR.values() else (lo, hi)


def is_exit_event(msg: BoardMessage) -> bool:
    """只命中單一交流道的「出口」仍成事件（單點）：
    004 R-01：壅塞類且全文含「壅塞」（「某出口壅塞」）；
    006 R-05：事故類且去除「二次事故」後全文仍含「事故」（「某出口事故」；DEC-10 排除「遠離二次事故」宣導句）。
    全文為 msg.text，字首類型標籤「交通事故」「交通壅塞」計入（視同 TDX 已標該類型）。"""
    w = msg.where
    if w is None or not w.place_only or w.place_kind != "exit":
        return False
    if msg.category == "congestion":
        return "壅塞" in msg.text
    if msg.category == "accident":
        return "事故" in msg.text.replace("二次事故", "")
    return False


def is_event_candidate(msg: BoardMessage) -> bool:
    w = msg.where
    return (
        msg.category in EVENT_CATEGORIES
        and w is not None
        and w.highway == msg.board.highway
        and w.km_from is not None
        and w.km_to is not None
        and (not w.place_only or is_exit_event(msg))
        and not w.other_highway
    )


def event_id(category: str, highway: str, direction: str | None, level: Level, anchor: str) -> str:
    """sha1(category|highway|direction|level|anchor) 前 12 碼（002 CR-03）。anchor 為下游端交流道區間
    （section_label，如「五股~林口」）；國道無交流道表時為「lo|hi」（取到 0.1 km）。"""
    key = f"{category}|{highway}|{direction or ''}|{level or ''}|{anchor}"
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]


def merge_spans(direction: str | None, spans: Iterable[tuple[float, float]]) -> list[tuple[float, float]]:
    """002 R-07：各則里程範圍中重疊或端點相接（含單點落在範圍內）者併為一段；回傳依行進方向排序的 (km_from, km_to)。"""
    out: list[list[float]] = []
    for lo, hi in sorted(tuple(sorted(sp)) for sp in spans):
        if out and lo <= out[-1][1]:
            out[-1][1] = max(out[-1][1], hi)
        else:
            out.append([lo, hi])
    ordered = [travel_order(direction, lo, hi) for lo, hi in out]
    return ordered if direction not in DEC_DIR.values() else ordered[::-1]


def downstream_section(direction: str | None, sections: Iterable[int]) -> int:
    """行進方向最下游的區間：北／西向取最小、南／東向與方向不明取最大。"""
    return min(sections) if direction in DEC_DIR.values() else max(sections)


# ---------- 合併（移植舊 build_events）----------

@dataclass(slots=True)
class Candidate:
    """參與合併的一則訊息；level 為任意可雜湊值（舊檔為「高架／平面」，新為 surface／elevated）。"""

    category: str
    highway: str
    level: Hashable
    direction: str | None
    km_from: float
    km_to: float
    place: str | None
    text: str
    member: Any


@dataclass(slots=True)
class MergedGroup:
    category: str
    highway: str
    level: Hashable
    direction: str | None
    km_from: float
    km_to: float
    place: str | None
    text: str
    members: list[Any] = field(default_factory=list)
    merged: int = 1  # 併入的同鍵訊息組數（含自己）；未併為 1
    sections: frozenset[int] = frozenset()  # 涵蓋的交流道區間（002 CR-03；未給交流道表時為空）


def merge_candidates(cands: Iterable[Candidate],
                     stops: dict[str, list[tuple[str, float]]] | None = None) -> list[MergedGroup]:
    """同 (category, highway, level, direction, km_from, km_to) 先併為一組，再依合併規則併組。

    stops 為 None（舊檔規則）：同 (category, highway, level, direction) 的範圍事件依 lo 排序，lo ≤ 前一筆 hi 者
    再併，原文取範圍最長者；單點事件不參與範圍合併。
    stops 給定（002 CR-03）：同 (category, highway, level, direction) 者，涵蓋交流道區間有交集或範圍重疊即併（遞移），
    單點也參與；該國道無交流道表時只用範圍重疊（單點落在範圍內或相接亦併）。里程取聯集，原文取範圍最長者（同長取先出現者）。
    輸出的 km_from／km_to 依行進方向排序（D-5 k；舊檔保留首筆原文順序）。"""
    by_key: dict[tuple, MergedGroup] = {}
    for c in cands:
        key = (c.category, c.highway, c.level, c.direction, c.km_from, c.km_to)
        g = by_key.get(key)
        if g is None:
            g = by_key[key] = MergedGroup(c.category, c.highway, c.level, c.direction,
                                          *travel_order(c.direction, c.km_from, c.km_to), c.place, c.text)
        g.members.append(c.member)
        if len(c.text) > len(g.text):
            g.text = c.text
    if stops is None:
        return _merge_legacy(list(by_key.values()))
    return _merge_by_section(list(by_key.values()), stops)


def merge_contiguous(cands: Iterable[Candidate]) -> list[MergedGroup]:
    """008 FR-010（research R-5）：只依範圍重疊或端點相接合併（union-find 遞移），不依交流道區間。

    同 (category, highway, level, direction) 者里程區間有交集（端點含入，單點落在範圍內亦算）即併；有任何間隔
    就分開。等同 merge_candidates(cands, stops={})——國道沒有交流道表時 _merge_by_section 只用範圍重疊——
    此函式明示意圖，呼叫端不必依賴「傳空 dict」的細節。web 的 build_status 仍以交流道表合併（002 CR-03）。"""
    return merge_candidates(cands, stops={})


def _merge_legacy(groups_in: list[MergedGroup]) -> list[MergedGroup]:
    merged: list[MergedGroup] = []
    ranges: dict[tuple, list[MergedGroup]] = {}
    for g in groups_in:
        if g.km_from == g.km_to:
            merged.append(g)
        else:
            ranges.setdefault((g.category, g.highway, g.level, g.direction), []).append(g)
    for groups in ranges.values():
        groups.sort(key=lambda e: min(e.km_from, e.km_to))
        cur: MergedGroup | None = None
        cur_lo = cur_hi = cur_span = 0.0
        for g in groups:
            lo, hi = sorted((g.km_from, g.km_to))
            if cur is not None and lo <= cur_hi:
                if hi - lo > cur_span:
                    cur.text, cur_span = g.text, hi - lo
                cur_hi = max(cur_hi, hi)
                cur.members.extend(g.members)
                cur.merged += 1
                cur.km_from, cur.km_to = travel_order(cur.direction, cur_lo, cur_hi)
            else:
                cur = MergedGroup(g.category, g.highway, g.level, g.direction, g.km_from, g.km_to, g.place, g.text,
                                  list(g.members))
                cur_lo, cur_hi, cur_span = lo, hi, hi - lo
                merged.append(cur)
    return merged


def _root(parent: list[int], i: int) -> int:
    """union-find：回傳 i 所在連通組的代表（路徑壓縮）。"""
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


def _merge_by_section(groups_in: list[MergedGroup], stops: dict[str, list[tuple[str, float]]]) -> list[MergedGroup]:
    by_key: dict[tuple, list[MergedGroup]] = {}
    for g in groups_in:
        by_key.setdefault((g.category, g.highway, g.level, g.direction), []).append(g)
    out: list[MergedGroup] = []
    for groups in by_key.values():  # groups 依訊息先出現順序
        hw_stops = stops.get(groups[0].highway) or []
        spans = [tuple(sorted((g.km_from, g.km_to))) for g in groups]
        sections = [sections_of(hw_stops, lo, hi) if hw_stops else frozenset() for lo, hi in spans]
        parent = list(range(len(groups)))
        for i in range(len(groups)):
            for j in range(i + 1, len(groups)):
                (a_lo, a_hi), (b_lo, b_hi) = spans[i], spans[j]
                # 範圍重疊或端點相接（單點落在範圍內亦算，R-03／決策 #4）
                ranges_overlap = a_lo <= b_hi and b_lo <= a_hi
                if ranges_overlap or sections[i] & sections[j]:
                    parent[_root(parent, i)] = _root(parent, j)
        components: dict[int, list[int]] = {}
        for i in range(len(groups)):
            components.setdefault(_root(parent, i), []).append(i)
        for member_ix in sorted(components.values(), key=lambda ix: min(spans[i][0] for i in ix)):
            member_ix.sort(key=lambda i: spans[i][0])
            first = groups[member_ix[0]]
            lo, hi = min(spans[i][0] for i in member_ix), max(spans[i][1] for i in member_ix)
            # 原文取範圍最長者；同長取先出現者（groups 的索引即出現順序）
            longest = max(member_ix, key=lambda i: (spans[i][1] - spans[i][0], -i))
            km_from, km_to = travel_order(first.direction, lo, hi)
            out.append(MergedGroup(
                category=first.category, highway=first.highway, level=first.level, direction=first.direction,
                km_from=km_from, km_to=km_to, place=first.place, text=groups[longest].text,
                members=[m for i in member_ix for m in groups[i].members], merged=len(member_ix),
                sections=frozenset().union(*(sections[i] for i in member_ix)),
            ))
    return out


# ---------- 對外 ----------

def event_candidates(msgs: Sequence[BoardMessage]) -> list[Candidate]:
    """成為事件的訊息（is_event_candidate）→ 合併用的 Candidate；member 為訊息在 msgs 中的索引。

    web（build_status）與 agent 群組（008 domain/conditions）共用，判讀與候選條件只此一份（008 FR-010）。"""
    return [
        Candidate(m.category, m.where.highway, m.where.level, m.where.direction, m.where.km_from, m.where.km_to,
                  m.where.place, m.text, i)
        for i, m in enumerate(msgs)
        if is_event_candidate(m) and m.where is not None  # where 檢查只為型別收斂
    ]


def build_status(msgs: Sequence[BoardMessage],
                 places: dict[str, dict[str, float]]) -> tuple[list[Event], list[OtherMessage]]:
    """回傳 (事件, 其他看板訊息)。其他看板訊息含事件來源（eventId 非 None），供前端「已通過」使用。"""
    cands = event_candidates(msgs)
    cands_by_member = {c.member: c for c in cands}
    events: list[Event] = []
    event_of: dict[int, str] = {}
    stops = {hw: menu_stops(table) for hw, table in places.items()}
    for g in merge_candidates(cands, stops):
        hw_stops = stops.get(g.highway) or []
        if g.sections and hw_stops:
            anchor = section_label(hw_stops, downstream_section(g.direction, g.sections))
        else:
            lo, hi = sorted((g.km_from, g.km_to))
            anchor = f"{round(lo, 1):.1f}|{round(hi, 1):.1f}"
        eid = event_id(g.category, g.highway, g.direction, g.level, anchor)  # type: ignore[arg-type]
        near_from, near_to = near_places(places.get(g.highway, {}), g.km_from, g.km_to)
        table = places.get(g.highway, {})
        segments = tuple(Segment(a, b, *near_places(table, a, b))
                         for a, b in merge_spans(g.direction, ((cands_by_member[i].km_from, cands_by_member[i].km_to)
                                                                for i in g.members)))
        sources = []
        for i in g.members:
            b = msgs[i].board
            sources.append(Source(board_id=b.id, board_direction=b.direction, board_level=b.level, board_km=b.km,
                                  text=msgs[i].text))
            event_of[i] = eid
        events.append(Event(
            id=eid, category=g.category, highway=g.highway, direction=g.direction, level=g.level,  # type: ignore[arg-type]
            km_from=g.km_from, km_to=g.km_to, near_from=near_from, near_to=near_to, summary=summarize(g.text),
            sources=tuple(sources), segments=segments, text=g.text, place=g.place,
        ))

    messages = [
        OtherMessage(board_id=m.board.id, highway=m.board.highway, direction=m.board.direction, level=m.board.level,
                     km=m.board.km, text=m.text, category=m.category, event_id=event_of.get(i))  # type: ignore[arg-type]
        for i, m in enumerate(msgs)
        if m.category in EVENT_CATEGORIES and not (m.where is not None and m.where.other_highway)
    ]
    return events, messages


def build_events(msgs: Sequence[BoardMessage], places: dict[str, dict[str, float]]) -> list[Event]:
    return build_status(msgs, places)[0]
