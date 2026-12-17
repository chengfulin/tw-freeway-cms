"""008 domain/conditions.py 的單元測試（FR-009～FR-013；data-model §5；research R-5、R-6）。

以 make_message（與 web 同一份判讀）產生看板訊息，經 segment_events → select_conditions 驗證選取、合併、排序。

ISP 分割表（§TR-7）；每個 story 新增的案例補進此表。

| 特徵 | blocks | base |
|---|---|---|
| E1 事件與查詢範圍 | a 在範圍內｜b 在範圍外｜c 只碰到端點｜d 部分重疊 | a |
| E2 事件方向 | a 與查詢方向相同｜b None（雙向、判不出）｜c 相反方向 | a |
| E3 同鍵路段的關係 | a 單段｜b 重疊或端點相同（併）｜c 有間隔（分開） | a |
| E4 事件原文 | a 1 則｜b 多則、有重複｜c 超過 5 則不同 | a |
| E5 排序 | a 單一類別｜b 多類別｜c 單查遞減方向｜d 單查遞增方向或雙向 | a |
| M1 訊息定位 | a 看板位置｜b 文字所指本國道地點（placeKm）｜c 別條道路（aboutRoad）｜d 別條國道（不列） | a |
| M2 看板方向 | a 與查詢方向相同｜b None（無方向資料）｜c 相反方向 | a |
| M3 同（類別、看板方向、原文） | a 1 面看板｜b 多面看板全在範圍內｜c 只有部分看板在範圍內 | a |

US1 案例：US1-1（E3c、E4a）、US1-2（E1b）、US1-5（E2b）、US1-6（M1b）、US1-7（空）、US1-8（E5b～d）、
US1-9（E4c）、US1-10（E3b、E3c）、E1c、E1d、E2c、M1c、M1d、M2b、M2c、M3b、M3c（M1a／M1b 各一）、事件候選不入訊息。
"""

from __future__ import annotations

import pytest

from app.domain.conditions import RoadMessage, SegmentEvent, segment_events, select_conditions
from app.domain.events import make_message
from app.domain.models import Board, BoardMessage
from app.domain.query import ResolvedQuery
from tests.agent_places import AGENT_PLACES

# 國 3 加一個 34K 的入口（US1-6：「某入口封閉」，入口里程 34K）；其餘同 AGENT_PLACES
PLACES: dict[str, dict[str, float]] = {**AGENT_PLACES, "3": {**AGENT_PLACES["3"], "土城": 34.0}}


def board(highway: str, direction: str | None, km: float, bid: str | None = None) -> Board:
    return Board(id=bid or f"b-{highway}-{direction}-{km}", highway=highway, elevated=False,  # type: ignore[arg-type]
                 direction=direction, km=km, mainline=True)  # type: ignore[arg-type]


def msgs(*rows: tuple[Board, str]) -> list[BoardMessage]:
    out = []
    for b, text in rows:
        m = make_message(b, text, None, PLACES)
        assert m is not None
        out.append(m)
    return out


def q(highway: str, lo: float, hi: float, *directions: str) -> ResolvedQuery:
    dirs = directions or (("W", "E") if highway == "2" else ("N", "S"))
    return ResolvedQuery(highway=highway, directions=dirs, lo=lo, hi=hi)  # type: ignore[arg-type]


def select(rows: list[BoardMessage], query: ResolvedQuery) -> tuple[list[SegmentEvent], list[RoadMessage]]:
    return select_conditions(segment_events(rows, PLACES), query)


def spans(events: list[SegmentEvent]) -> list[tuple[str, float, float]]:
    return [(e.category, e.km_from, e.km_to) for e in events]


US1_1 = [
    (board("5", "S", 44.0), "國5 南向45-50K外線施工 請小心駕駛"),
    (board("5", "S", 50.5), "51-53K內側封閉"),
]


# ---------- 事件 ----------

def test_us1_1_disjoint_segments_split_with_own_texts() -> None:
    """US1-1：國 5 南向 45–50K 外線施工與 51–53K 內側封閉 → 兩件 work；「內側封閉」只在後者。"""
    events, _ = select(msgs(*US1_1), q("5", 40, 53, "S"))
    assert spans(events) == [("work", 45.0, 50.0), ("work", 51.0, 53.0)]
    assert all("內側封閉" not in t for t in events[0].texts)
    assert events[1].texts == ("51-53K內側封閉",)
    assert events[0].near == ("羅東",) and events[1].near == ("蘇澳",)
    assert (events[0].direction, events[0].level, events[0].boards) == ("S", None, 1)


def test_us1_2_events_outside_range_excluded() -> None:
    """US1-2：同一資料查國 5、0 到 30、南向 → 不含上述兩件。"""
    events, messages = select(msgs(*US1_1), q("5", 0, 30, "S"))
    assert events == [] and messages == []


def test_us1_5_direction_none_event_listed_in_single_direction_query() -> None:
    """US1-5：方向為雙向的事件，指定單一方向查詢仍列入，direction 為 None。"""
    rows = msgs((board("5", "S", 18.0), "國5 雙向20K 施工"))
    for d in ("N", "S"):
        events, _ = select(rows, q("5", 15, 25, d))
        assert [(e.direction, e.km_from) for e in events] == [(None, 20.0)]


def test_008_fr009_opposite_direction_event_excluded() -> None:
    events, _ = select(msgs(*US1_1), q("5", 40, 53, "N"))
    assert events == []


def test_us1_7_empty_range_returns_empty_lists() -> None:
    """US1-7：範圍內沒有任何事件與訊息 → 兩個空陣列。"""
    rows = msgs(*US1_1, (board("3", "S", 30.0), "土城入口封閉"))
    assert select(rows, q("1", 200, 220)) == ([], [])


def test_us1_8_category_then_mileage_order() -> None:
    """US1-8：一施工兩壅塞 → 壅塞在前；北向里程由大到小、南向由小到大（FR-012）。"""
    north = msgs((board("1", "N", 125.0), "北向 115-113K 內線施工"),
                 (board("1", "N", 125.0), "北向 110-108K 壅塞"),
                 (board("1", "N", 125.0), "北向 120-118K 壅塞"))
    events, _ = select(north, q("1", 100, 130, "N"))
    assert spans(events) == [("congestion", 120.0, 118.0), ("congestion", 110.0, 108.0), ("work", 115.0, 113.0)]

    south = msgs((board("1", "S", 100.0), "南向 113-115K 內線施工"),
                 (board("1", "S", 100.0), "南向 118-120K 壅塞"),
                 (board("1", "S", 100.0), "南向 108-110K 壅塞"))
    events, _ = select(south, q("1", 100, 130, "S"))
    assert spans(events) == [("congestion", 108.0, 110.0), ("congestion", 118.0, 120.0), ("work", 113.0, 115.0)]


def test_008_fr012_both_directions_ascending_by_km_from() -> None:
    """雙向查詢一律由小到大（依 km_from）；北向事件的 km_from 是較大端。"""
    rows = msgs((board("1", "N", 125.0), "北向 120-118K 壅塞"), (board("1", "S", 100.0), "南向 108-110K 壅塞"))
    events, _ = select(rows, q("1", 100, 130))
    assert spans(events) == [("congestion", 108.0, 110.0), ("congestion", 120.0, 118.0)]


def test_us1_9_texts_capped_at_5_longest_first_boards_count_all() -> None:
    """US1-9：6 則不同原文 → texts 5 則、涵蓋範圍最大者第一；boards 計入全部看板（含重複原文的看板）。"""
    rows = msgs(
        (board("3", "S", 39.0, "b1"), "南向 44-46K 施工中"),  # 2
        (board("3", "S", 39.1, "b2"), "南向 42-48K 施工"),  # 6
        (board("3", "S", 39.2, "b3"), "南向 45-45.5K 施工"),  # 0.5
        (board("3", "S", 39.3, "b4"), "南向 40-50K 外線施工"),  # 10
        (board("3", "S", 39.4, "b5"), "南向 43-47K 施工 慢行"),  # 4
        (board("3", "S", 39.5, "b6"), "南向 41-49K 外線施工 請小心"),  # 8
        (board("3", "S", 39.6, "b7"), "南向 40-50K 外線施工"),  # 與 b4 相同
    )
    (event,) = select(rows, q("3", 30, 60, "S"))[0]
    assert event.texts == ("南向 40-50K 外線施工", "南向 41-49K 外線施工 請小心", "南向 42-48K 施工",
                           "南向 43-47K 施工 慢行", "南向 44-46K 施工中")
    assert event.boards == 7
    assert (event.km_from, event.km_to) == (40.0, 50.0)


def test_008_r6_texts_same_length_ordered_by_start_then_message_order() -> None:
    """research R-6：範圍長度相同時起點小者在前；長度與起點都相同時依訊息順序。"""
    rows = msgs((board("3", "S", 39.0), "南向 44-46K 施工 B"),
                (board("3", "S", 39.0), "南向 42-44K 施工"),
                (board("3", "S", 39.0), "南向 44-46K 施工 A"))
    (event,) = select(rows, q("3", 30, 60, "S"))[0]
    assert event.texts == ("南向 42-44K 施工", "南向 44-46K 施工 B", "南向 44-46K 施工 A")
    assert event.boards == 1


@pytest.mark.parametrize(("second", "expected"), [
    ("南向 50-53K 施工", [("work", 45.0, 53.0)]),
    ("南向 50.1-53K 施工", [("work", 45.0, 50.0), ("work", 50.1, 53.0)]),
])
def test_us1_10_touching_merges_gap_splits(second: str, expected: list[tuple[str, float, float]]) -> None:
    """US1-10：同方向 45–50K 與 50–53K 併為 45→53；後者為 50.1–53K 則分開。"""
    rows = msgs((board("3", "S", 40.0), "南向 45-50K 施工"), (board("3", "S", 40.0), second))
    assert spans(select(rows, q("3", 40, 60, "S"))[0]) == expected


@pytest.mark.parametrize(("lo", "hi"), [(35, 40), (30, 33), (34, 34)])
def test_008_fr009_endpoint_touch_and_partial_overlap_included(lo: float, hi: float) -> None:
    """Edge Cases：事件 33→35、查 35 到 40（或 30 到 33）→ 端點含入；查單點 34 → 部分重疊。"""
    rows = msgs((board("3", "S", 30.0), "33-35K 施工"))
    assert spans(select(rows, q("3", lo, hi, "S"))[0]) == [("work", 33.0, 35.0)]


def test_008_fr013_event_candidates_not_in_messages() -> None:
    """成為事件的訊息不再列在 messages。"""
    _, messages = select(msgs(*US1_1), q("5", 40, 53, "S"))
    assert messages == []


# ---------- 看板訊息 ----------

def test_us1_6_message_located_by_text_place() -> None:
    """US1-6：30K 看板「某入口封閉」，入口 34K，查 33 到 35 → messages 一筆，placeKm 34、boardKm 含 30。"""
    _, messages = select(msgs((board("3", "S", 30.0), "土城入口封閉")), q("3", 33, 35))
    assert messages == [RoadMessage(category="work", direction="S", text="土城入口封閉", board_km=(30.0,),
                                    place_km=34.0, about_road=None)]


def test_008_fr013_text_place_outside_range_excluded_even_if_board_inside() -> None:
    """文字能定位時以地點判斷：看板 34K 在範圍內、但入口 34K 在範圍外（查 20 到 30）→ 不列。"""
    _, messages = select(msgs((board("3", "S", 25.0), "土城入口封閉")), q("3", 20, 30))
    assert messages == []


def test_008_fr013_other_road_listed_with_about_road() -> None:
    """看板談台 61 → aboutRoad 為「台61」、placeKm 為 None、以看板位置判斷。"""
    _, messages = select(msgs((board("3", "S", 34.0), "台61西濱快速道路 施工封閉")), q("3", 33, 35))
    assert [(m.text, m.about_road, m.place_km, m.board_km) for m in messages] == [
        ("台61西濱快速道路 施工封閉", "台61", None, (34.0,))]


def test_008_fr013_other_highway_not_listed() -> None:
    """看板談別條國道（國 3 看板寫國 1）→ 不列（001 D-6）。"""
    assert select(msgs((board("3", "S", 34.0), "國1 北向 50K 施工")), q("3", 33, 35)) == ([], [])


def test_008_fr013_same_category_direction_text_merged_board_km_ordered() -> None:
    """類別、看板方向、原文相同者併為一筆，boardKm 不重複、依查詢方向排序（單查遞減方向由大到小）。"""
    rows = msgs((board("3", None, 33.5, "a"), "注意施工車輛"), (board("3", None, 34.5, "b"), "注意施工車輛"),
                (board("3", None, 33.5, "c"), "注意施工車輛"))
    _, north = select(rows, q("3", 33, 35, "N"))
    _, south = select(rows, q("3", 33, 35, "S"))
    _, both = select(rows, q("3", 33, 35))
    assert [m.board_km for m in north] == [(34.5, 33.5)]
    assert [m.board_km for m in south] == [(33.5, 34.5)] == [m.board_km for m in both]
    assert north[0].direction is None


def test_008_fr013_board_direction_filter() -> None:
    """看板方向與查詢相反 → 不列；無方向資料的看板在單向查詢仍列入（M2b、M2c）。"""
    rows = msgs((board("3", "N", 34.0), "雨天路滑 小心駕駛"))
    assert select(rows, q("3", 33, 35, "S"))[1] == []
    assert [m.category for m in select(rows, q("3", 33, 35, "N"))[1]] == ["weather"]


def test_008_fr013_board_location_only_in_range_boards_listed() -> None:
    """以看板位置判斷時，同一則訊息只列範圍內的看板。"""
    rows = msgs((board("3", "S", 30.0, "a"), "注意施工車輛"), (board("3", "S", 34.0, "b"), "注意施工車輛"))
    _, messages = select(rows, q("3", 33, 35))
    assert [m.board_km for m in messages] == [(34.0,)]


def test_008_fr013_text_located_all_boards_listed() -> None:
    """以文字所指地點判斷時，同一則訊息的看板全部列出（看板本身可在範圍外）。"""
    rows = msgs((board("3", "S", 30.0, "a"), "土城入口封閉"), (board("3", "S", 40.0, "b"), "土城入口封閉"))
    _, messages = select(rows, q("3", 33, 35))
    assert [(m.board_km, m.place_km) for m in messages] == [((30.0, 40.0), 34.0)]


def test_008_fr013_messages_ordered_by_category_then_first_board_km() -> None:
    rows = msgs((board("3", None, 34.5), "雨天路滑 小心駕駛"), (board("3", None, 34.0), "注意施工車輛"),
                (board("3", None, 33.5), "前方施工 請減速"))
    _, messages = select(rows, q("3", 33, 35, "N"))
    assert [(m.category, m.board_km[0]) for m in messages] == [("work", 34.0), ("work", 33.5), ("weather", 34.5)]


def test_008_fr010_snapshot_events_keyed_by_highway() -> None:
    """segment_events 依國道存放、未依查詢篩選；查別條國道不會拿到。"""
    snap = segment_events(msgs(*US1_1), PLACES)
    assert set(snap.events) == {"5"}
    assert select_conditions(snap, q("3", 40, 53)) == ([], [])
