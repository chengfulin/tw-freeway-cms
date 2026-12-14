"""看板訊息 → 事件與其他看板訊息（FR-005、FR-006；移植舊 load_live 的訊息判讀與 build_events 的合併）。

與舊檔的差異（spec 偏離 D-5、D-6）：
- 五類皆判讀位置，天候判得出里程者成為事件（D-5 c）。
- 成為事件須：category ∈ 五類 ∧ where.highway＝看板所在國道 ∧ km_from 非 None ∧ ¬other_highway（D-5 e）
  ∧ (¬place_only（D-5 d）∨ 004 R-01：壅塞類、命中單一「出口」（place_kind＝exit）且正規化後文字含「壅塞」)
  ∧ (¬place_alias ∨ 004 R-05：施工類且正規化後文字無日期時間（has_datetime）)。
- 其他看板訊息只出五類且非別條國道；旅行時間與宣導不出（D-6）。
- D-5 j：國 1 看板訊息未寫層別（判讀 level 為 None）、事件里程區間與高架段（elevatedRanges）重疊者判為平面。
  不看看板本身是否高架：同一則「國1…」訊息在平面與高架看板上判讀結果相同，不因合併鍵含 level 而拆成兩筆。
- D-5 k：事件 km_from／km_to 依行進方向排序（北／西向遞減，南／東向與方向不明（雙向）遞增；data-model）。
- 002 CR-03：同類型、同國道、同方向、同層別且涵蓋同一交流道區間（places.sections_of）的訊息合併為一筆，
  單點事件也參與（舊檔單點不併入範圍事件）；範圍重疊（舊檔規則）仍合併。事件 id 以下游端交流道區間為錨點，
  不含里程，範圍伸縮不換 id。stops=None 走舊檔規則（_merge_legacy），只供舊工具差異比對測試使用。
"""

from __future__ import annotations

import dataclasses
import hashlib
import re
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

    elevated_ranges 為國 1 高架段里程範圍（polylines.elevated_ranges）；給定時套用 D-5 j 平面推定。
    """
    text = norm_text(raw_text)
    if not text:
        return None
    category = classify(text, type_)
    where = interpret(text, board, places) if category in EVENT_CATEGORIES else None
    if where is not None and infer_surface(board, where, elevated_ranges):
        where = dataclasses.replace(where, level="surface")
    return BoardMessage(board=board, text=text, category=category, where=where)


def infer_surface(board: Board, where: Where, elevated_ranges: Sequence[tuple[float, float]]) -> bool:
    """D-5 j：國 1 看板、判讀為國 1、原文未寫層別、里程區間與任一高架段重疊（端點含入）→ 平面。

    「原文未寫層別」＝ interpret 判得 level 為 None（高架看板無國道前綴者已判為高架，不在此列）。
    不看看板是否高架，避免同一則訊息在平面／高架看板上判讀不同而拆成兩筆事件。
    """
    if board.highway != "1" or where.highway != "1" or where.level is not None:
        return False
    if where.km_from is None or where.km_to is None:
        return False
    lo, hi = sorted((where.km_from, where.km_to))
    return any(lo <= r_hi and hi >= r_lo for r_lo, r_hi in elevated_ranges)


def travel_order(direction: str | None, lo: float, hi: float) -> tuple[float, float]:
    """D-5 k：依行進方向排出 (km_from, km_to)；北／西向遞減，其餘（含 None＝雙向）遞增。"""
    lo, hi = sorted((lo, hi))
    return (hi, lo) if direction in DEC_DIR.values() else (lo, hi)


def is_exit_congestion(msg: BoardMessage) -> bool:
    """004 R-01：壅塞類、只命中單一交流道的「出口」、全文含「壅塞」→ 單一出入口仍成事件（「某出口壅塞」）。"""
    w = msg.where
    return (
        msg.category == "congestion" and w is not None and w.place_only and w.place_kind == "exit"
        and "壅塞" in msg.text
    )


# 004 R-05 (d)：日期時間。時段「n-n」「n~n」「n至n」後緊接數字、小數或（可隔空白）K／k、公里、車道、線道、線者
# 不算；lookahead 含 \d 防回溯（「18-22K」不得縮成「18-2」命中、「2-13車道」不得縮成「2-1」命中）。
_RE_DATETIME = re.compile(
    r"\d+\s*[日月時點]"
    r"|\d+\s*/\s*\d+"
    r"|\d+\s*:\s*\d+"
    r"|\d+\s*(?:-|~|至)\s*\d+(?!\d|\.\d|\s*(?:[Kk]|公里|車道|線道|線))"
    r"|今晚|今日|今天|今夜|今明|明日|明天|明晚|明起|後天|每日|每晚|夜間|深夜|凌晨|清晨|晚間|上午|下午|週末|預告"
)


def has_datetime(text: str) -> bool:
    """004 R-05 (d)：norm_text 後的原文含日期時間（「即日起」單獨出現不算；「n號」不列入）。"""
    return _RE_DATETIME.search(text) is not None


def is_alias_work(msg: BoardMessage) -> bool:
    """004 R-05 (a)(d)：別名定位的訊息須為施工類且無日期時間（interpret 不看類別，故在此把關）。"""
    return msg.category == "work" and not has_datetime(msg.text)


def is_event_candidate(msg: BoardMessage) -> bool:
    w = msg.where
    return (
        msg.category in EVENT_CATEGORIES
        and w is not None
        and w.highway == msg.board.highway
        and w.km_from is not None
        and w.km_to is not None
        and (not w.place_only or is_exit_congestion(msg))
        and (not w.place_alias or is_alias_work(msg))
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

def build_status(msgs: Sequence[BoardMessage],
                 places: dict[str, dict[str, float]]) -> tuple[list[Event], list[OtherMessage]]:
    """回傳 (事件, 其他看板訊息)。其他看板訊息含事件來源（eventId 非 None），供前端「已通過」使用。"""
    cands = [
        Candidate(m.category, m.where.highway, m.where.level, m.where.direction, m.where.km_from, m.where.km_to,
                  m.where.place, m.text, i)
        for i, m in enumerate(msgs)
        if is_event_candidate(m) and m.where is not None  # where 檢查只為型別收斂
    ]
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
