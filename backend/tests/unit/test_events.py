"""T014：build_events／OtherMessage（FR-005、FR-006；spec 偏離 D-5 c／d／e／j／k、D-6）。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.events import build_events, build_status, event_id, make_message
from app.domain.models import Board
from app.domain.places import menu_stops, sections_of

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures" / "prototype-v3"
PLACES: dict[str, dict[str, float]] = {
    k: {name: float(km) for name, km in v["ic"]}
    for k, v in json.loads((FIXTURES / "hw.json").read_text(encoding="utf-8"))["data"].items()
}


def board(highway: str, direction: str | None, km: float, elevated: bool = False, bid: str | None = None) -> Board:
    return Board(id=bid or f"b-{highway}-{direction}-{km}{'-H' if elevated else ''}", highway=highway,
                 elevated=elevated, direction=direction, km=km, mainline=True, lat=0.0, lon=0.0)


ELEVATED = ((12.0, 70.0),)  # 測試用國 1 高架段（汐五＋五楊的概略範圍）


def msgs(*rows, ranges=()):
    out = []
    for b, text in rows:
        m = make_message(b, text, None, PLACES, ranges)
        assert m is not None
        out.append(m)
    return out


# ---------- 成為事件的條件 ----------

def test_located_five_categories_become_events():
    evs = build_events(msgs(
        (board("1", "N", 98.6), "國1北向96K事故 佔用內側車道"),
        (board("1", "S", 33.9), "國1南向35.2K 散落物 注意"),
        (board("1", "S", 37.5), "國1南向39-41K 強風 減速慢行"),  # D-5 c：天候判得出里程 → 事件
    ), PLACES)
    assert sorted(e.category for e in evs) == ["accident", "obstacle", "weather"]


def test_non_event_messages():
    evs = build_events(msgs(
        (board("1", "N", 101.3), "新竹出口車多 請提早變換車道"),  # D-5 d：只命中單一出口（無「壅塞」，004 R-01 外）
        (board("1", "N", 103.0), "國3南向31-34K壅塞 車速20以下"),  # D-5 e：別條國道
        (board("1", "N", 105.0), "天雨路滑 減速慢行"),  # 無里程
        (board("1", "N", 109.0), "往新竹 8分鐘"),  # 旅行時間
        (board("3", "S", 29.5), "注意車距 減速慢行"),  # 宣導
        (board("1", "N", 50.0), "台62 壅塞"),  # 非本國道
        (board("5", "S", 20.5), "今晚 23 時起 南向外側車道封閉預告"),  # 無里程
    ), PLACES)
    assert evs == []


def test_between_places_becomes_event():
    (ev,) = build_events(msgs((board("1", "S", 20.0), "內湖至圓山 壅塞")), PLACES)
    assert (ev.highway, ev.direction, ev.km_from, ev.km_to) == ("1", "S", 17.0, 23.4)
    assert (ev.near_from, ev.near_to) == ("內湖", "圓山")


# ---------- 合併（FR-005）----------

def test_same_key_merges_and_counts_boards():
    (ev,) = build_events(msgs(
        (board("3", "S", 29.5), "國3南向32K事故 外側車道封閉"),
        (board("3", "S", 31.0), "前方32K事故 請減速"),
    ), PLACES)
    assert len(ev.sources) == 2  # 「2 面看板」
    assert ev.summary == "外側車道封閉"  # 同鍵取較長原文
    assert [s.board_km for s in ev.sources] == [29.5, 31.0]


def test_overlapping_ranges_merge_and_keep_travel_order():
    """E1：三面看板寫的起點不同，重疊範圍併為一筆；北向 kmFrom > kmTo。"""
    (ev,) = build_events(msgs(
        (board("1", "N", 108.5), "國1北向106-100K壅塞 車速30以下"),
        (board("1", "N", 106.8), "國1北向104-100K壅塞"),
        (board("1", "N", 104.9), "北向103-100K 車多壅塞"),
    ), PLACES)
    assert (ev.category, ev.direction, ev.km_from, ev.km_to) == ("congestion", "N", 106.0, 100.0)
    assert len(ev.sources) == 3
    assert ev.summary == "車速 30 以下"
    assert (ev.near_from, ev.near_to) == ("頭份", "新竹系統")


def test_merge_takes_summary_from_longest_range():
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0, bid="a"), "國1南向15-18K壅塞 車多"),
        (board("1", "S", 12.0, bid="b"), "國1南向17-26K壅塞 車速20以下"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (15.0, 26.0)
    assert ev.summary == "車速 20 以下"


def test_merge_summary_tie_takes_first_received():
    """002 R-03：範圍同長時，摘要取先出現的那則（不是里程較小者）。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0, bid="a"), "國1南向20-23K壅塞 車多"),
        (board("1", "S", 12.0, bid="b"), "國1南向17-20K壅塞 車速20以下"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (17.0, 23.0)
    assert ev.summary == "車多"


def test_southbound_travel_order():
    (ev,) = build_events(msgs((board("1", "S", 20.6), "國1南向23-27K壅塞 車速20以下")), PLACES)
    assert (ev.km_from, ev.km_to) == (23.0, 27.0)


def test_ranges_in_different_sections_do_not_merge():
    """002 CR-03：不重疊、也不共享交流道區間（15–16K 屬汐止系統~東湖／東湖~內湖，24–25K 屬圓山~台北）→ 兩筆。"""
    evs = build_events(msgs(
        (board("1", "S", 10.0), "國1南向15-16K壅塞"),
        (board("1", "S", 12.0), "國1南向24-25K壅塞"),
    ), PLACES)
    assert len(evs) == 2


def test_disjoint_ranges_in_same_section_merge():
    """002 CR-03：不重疊但同屬一個交流道區間（內湖 17~圓山 23.4）→ 一筆，里程取聯集。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0), "國1南向18-19K壅塞"),
        (board("1", "S", 12.0), "國1南向21-22K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (18.0, 22.0)
    assert len(ev.sources) == 2


def test_point_event_joins_range_in_same_section():
    """002 CR-03（handback #10）：單點事件與涵蓋同一交流道區間的範圍事件合併（舊檔不併）。"""
    (ev,) = build_events(msgs(
        (board("1", "N", 108.5), "國1北向106-100K壅塞"),
        (board("1", "N", 104.0), "國1北向103K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (106.0, 100.0)
    assert len(ev.sources) == 2
    assert ev.text == "國1北向106-100K壅塞"  # 原文取範圍最長者


def test_range_ending_on_interchange_does_not_reach_next_section():
    """002 CR-03：範圍端點恰在交流道上不跨到另一側。頭份–新竹系統與新竹–竹北 之間隔著新竹系統~新竹 一整段，
    若端點算進兩側就會經由該段相連而合併；只算有正長度重疊的區間 → 兩筆。"""
    evs = build_events(msgs(
        (board("1", "N", 112.0), "國1北向110.4-99.6K壅塞"),
        (board("1", "N", 97.0), "國1北向95.6-91.2K壅塞"),
    ), PLACES)
    assert len(evs) == 2


def test_point_on_interchange_belongs_to_both_sections():
    """002 CR-03：單點恰在交流道（新竹系統 99.6K）上時同屬兩側區間，與兩側的範圍事件都可合併。"""
    (ev,) = build_events(msgs(
        (board("1", "N", 112.0), "國1北向105-100K事故"),
        (board("1", "N", 101.0), "國1北向99.6K事故"),
        (board("1", "N", 99.0), "國1北向99-97K事故"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (105.0, 97.0)


def test_different_category_level_or_direction_do_not_merge():
    evs = build_events(msgs(
        (board("1", "S", 26.0), "國1南向30K 事故"),
        (board("1", "S", 26.0, elevated=True), "國1高架南向30K 事故"),
        (board("1", "N", 32.0), "國1北向30K 事故"),
        (board("1", "S", 26.0), "國1南向30K 散落物"),
    ), PLACES)
    assert len(evs) == 4


def test_reversed_text_order_normalized_to_travel_direction():
    """D-5 k：北向遞減、南向遞增，與原文寫法無關。"""
    (n,) = build_events(msgs((board("1", "N", 108.5), "國1北向100-106K壅塞")), PLACES)
    assert (n.km_from, n.km_to) == (106.0, 100.0)
    (s,) = build_events(msgs((board("1", "S", 20.0), "國1南向27-23K壅塞")), PLACES)
    assert (s.km_from, s.km_to) == (23.0, 27.0)
    (w,) = build_events(msgs((board("2", "W", 15.0), "國2西向3-8K壅塞")), PLACES)
    assert (w.direction, w.km_from, w.km_to) == ("W", 8.0, 3.0)
    (e,) = build_events(msgs((board("2", "E", 1.0), "國2東向8-3K壅塞")), PLACES)
    assert (e.direction, e.km_from, e.km_to) == ("E", 3.0, 8.0)


def test_both_directions_ascending():
    """D-5 k：方向為 None（雙向）時遞增。"""
    (ev,) = build_events(msgs((board("1", "S", 20.0), "國1雙向27-23K 施工")), PLACES)
    assert (ev.direction, ev.km_from, ev.km_to) == (None, 23.0, 27.0)


def test_merged_range_follows_travel_direction_regardless_of_first_member():
    """D-5 k：合併後範圍也依行進方向排序（舊檔保留首筆原文順序）。"""
    (ev,) = build_events(msgs(
        (board("1", "N", 108.5), "國1北向100-104K壅塞"),
        (board("1", "N", 109.0), "國1北向103-106K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (106.0, 100.0)
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0), "國1南向18-15K壅塞"),
        (board("1", "S", 12.0), "國1南向17-26K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (15.0, 26.0)


# ---------- 層別（D-5 j）----------

def test_surface_inferred_when_overlapping_elevated_range():
    (ev,) = build_events(msgs((board("1", "S", 26.0), "國1南向30K 事故"), ranges=ELEVATED), PLACES)
    assert ev.level == "surface"
    (ev,) = build_events(msgs((board("1", "S", 5.0), "國1南向8-13K 壅塞"), ranges=ELEVATED), PLACES)
    assert ev.level == "surface"  # 區間部分重疊即可
    (ev,) = build_events(msgs((board("1", "S", 5.0), "國1南向8-12K 壅塞"), ranges=ELEVATED), PLACES)
    assert ev.level == "surface"  # 端點含入


def test_surface_not_inferred_outside_range_or_without_ranges():
    (ev,) = build_events(msgs((board("1", "N", 98.6), "國1北向96K事故"), ranges=ELEVATED), PLACES)
    assert ev.level is None  # 不與高架段重疊
    (ev,) = build_events(msgs((board("1", "S", 26.0), "國1南向30K 事故")), PLACES)
    assert ev.level is None  # 未提供 elevatedRanges


def test_explicit_level_or_unprefixed_elevated_board_kept():
    evs = build_events(msgs(
        (board("1", "S", 26.0), "國1高架南向31K 事故"),
        (board("1", "S", 26.0, elevated=True), "前方35K 散落物"),  # 高架看板無國道前綴 → 高架
        (board("1", "S", 26.0), "國1平面南向40K 施工"),
        ranges=ELEVATED), PLACES)
    assert sorted((e.category, e.level) for e in evs) == [
        ("accident", "elevated"), ("obstacle", "elevated"), ("work", "surface")]


def test_surface_inference_only_for_highway_1():
    (ev,) = build_events(msgs((board("3", "S", 26.0), "國3南向30K 事故"), ranges=ELEVATED), PLACES)
    assert ev.level is None


def test_same_text_on_surface_and_elevated_boards_not_split():
    """D-5 j：規則不看看板層別，同一則「國1…」訊息在平面與高架看板上都判為平面、併為一筆。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 26.0), "國1南向30K 事故"),
        (board("1", "S", 26.0, elevated=True), "國1南向30K 事故"),
        ranges=ELEVATED), PLACES)
    assert ev.level == "surface" and len(ev.sources) == 2
    assert [s.board_level for s in ev.sources] == [None, "elevated"]


def _events(places, *rows):
    built = [make_message(b, t, None, places) for b, t in rows]
    return build_events([m for m in built if m is not None], places)


def test_touching_ranges_merge_by_overlap_rule():
    """002 CR-03 決策 #4：端點恰相接的範圍（20K 非交流道）照舊以範圍重疊合併。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0), "國1南向12-20K壅塞"),
        (board("1", "S", 11.0), "國1南向20-28K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (12.0, 28.0)


def test_boundary_sections_outside_first_and_last_interchange():
    """002 CR-03：國道端點外各為一個邊界區間；同邊界區間內合併，兩端邊界不互併。"""
    places = {"1": {"甲": 10.0, "乙": 20.0}, "2": {}, "3": {}, "5": {}}
    evs = _events(places,
                  (board("1", "N", 9.0), "國1北向2K事故"), (board("1", "N", 9.0), "國1北向5K事故"),
                  (board("1", "N", 30.0), "國1北向25K事故"), (board("1", "N", 30.0), "國1北向28K事故"))
    assert sorted((e.km_from, e.km_to, len(e.sources)) for e in evs) == [(5.0, 2.0, 2), (28.0, 25.0, 2)]
    by_km = {e.km_to: e for e in evs}
    assert by_km[2.0].id == event_id("accident", "1", "N", None, "^~甲")
    assert by_km[25.0].id == event_id("accident", "1", "N", None, "乙~$")


def test_highway_without_interchanges_falls_back_to_overlap_rule():
    """002 CR-03：國道無交流道表時只依範圍重疊合併（單點落在範圍內亦併，R-03／決策 #4），id 退回含里程 lo|hi。"""
    places = {"1": {}, "2": {}, "3": {}, "5": {}}
    evs = _events(places,
                  (board("1", "S", 10.0), "國1南向31-34K事故"), (board("1", "S", 10.0), "國1南向32K事故"),
                  (board("1", "S", 10.0), "國1南向40K事故"))
    assert sorted((e.km_from, e.km_to) for e in evs) == [(31.0, 34.0), (40.0, 40.0)]
    assert {e.id for e in evs} == {event_id("accident", "1", "S", None, "31.0|34.0"),
                                   event_id("accident", "1", "S", None, "40.0|40.0")}


def test_single_message_with_multiple_incidents_not_split():
    """002 CR-03 FR-006：單則「多起事故」「多處壅塞」原文不拆分。"""
    evs = build_events(msgs(
        (board("3", "S", 25.0), "國3南向30-34K 多起事故"),
        (board("1", "N", 75.0), "國1北向72-64K 多處壅塞"),
    ), PLACES)
    assert sorted((e.category, len(e.sources)) for e in evs) == [("accident", 1), ("congestion", 1)]


# ---------- 各段里程（002 R-07）----------

def _segs(ev):
    return [(sg.km_from, sg.km_to, sg.near_from, sg.near_to) for sg in ev.segments]


def test_segments_keep_unreported_gap_out():
    """US3-2：18–19K 與 21–22K 合併為一張卡，但保留兩段（段間不屬事件）。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 10.0), "國1南向18-19K壅塞"),
        (board("1", "S", 12.0), "國1南向21-22K壅塞"),
    ), PLACES)
    assert (ev.km_from, ev.km_to) == (18.0, 22.0)
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(18.0, 19.0), (21.0, 22.0)]


def test_segments_e14_e15_have_own_interchanges():
    """US3-6、US3-7：國 5 南向 15–17.5K、26–29.5K；各段自帶最近交流道。"""
    (ev,) = build_events(msgs(
        (board("5", "S", 12.0), "國5南向15-17.5K壅塞 車速20以下"),
        (board("5", "S", 24.0), "國5南向26-29.5K車多壅塞"),
    ), PLACES)
    assert _segs(ev) == [(15.0, 17.5, "坪林", None), (26.0, 29.5, "頭城", None)]
    assert (ev.near_from, ev.near_to) == ("坪林", "頭城")


def test_segments_follow_travel_direction_northbound():
    """US3-8a：北向各段依行進方向遞減排列。"""
    (ev,) = build_events(msgs(
        (board("5", "N", 32.0), "國5北向29.5-26K壅塞"),
        (board("5", "N", 20.0), "國5北向17.5-15K壅塞"),
    ), PLACES)
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(29.5, 26.0), (17.5, 15.0)]


def test_segments_ascending_when_direction_unknown():
    """002 Edge Case：方向不明（雙向）的各段依里程遞增排列。"""
    (ev,) = build_events(msgs(
        (board("1", "S", 15.0), "國1雙向21-22K 施工"),
        (board("1", "S", 15.0), "國1雙向19-18K 施工"),
    ), PLACES)
    assert ev.direction is None
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(18.0, 19.0), (21.0, 22.0)]


def test_point_inside_range_joins_segment_outside_becomes_own():
    """US3-8b：落在範圍內的單點併入該段；範圍外的單點自成一段。"""
    (ev,) = build_events(msgs(
        (board("3", "S", 30.0), "國3南向32-33K事故"),
        (board("3", "S", 30.0), "國3南向35K事故"),
    ), PLACES)
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(32.0, 33.0), (35.0, 35.0)]
    (ev,) = build_events(msgs(
        (board("3", "S", 30.0), "國3南向32-33K事故"),
        (board("3", "S", 30.0), "國3南向32.5K事故"),
    ), PLACES)
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(32.0, 33.0)]


def test_touching_and_overlapping_ranges_form_one_segment():
    """US3-4、US3-9：端點相接或重疊的範圍為同一段；單則看板報整段就是整段。"""
    (ev,) = build_events(msgs(
        (board("1", "N", 101.0), "國1北向99.6-95.6K壅塞"),
        (board("1", "N", 97.0), "國1北向95.6-91.2K壅塞"),
    ), PLACES)
    assert [(a, b) for a, b, *_ in _segs(ev)] == [(99.6, 91.2)]
    (ev,) = build_events(msgs((board("5", "S", 12.0), "國5南向15-29.5K壅塞"),), PLACES)
    assert _segs(ev) == [(15.0, 29.5, "坪林", "頭城")]


# ---------- id ----------

def test_event_id_formula():
    expected = hashlib.sha1("accident|1|N||新竹~新竹系統".encode()).hexdigest()[:12]
    assert event_id("accident", "1", "N", None, "新竹~新竹系統") == expected
    expected = hashlib.sha1(b"work|1|S|elevated|38.0|40.0").hexdigest()[:12]
    assert event_id("work", "1", "S", "elevated", "38.0|40.0") == expected


def _id(*rows):
    (ev,) = build_events(msgs(*rows), PLACES)
    return ev.id


def test_event_id_anchored_at_downstream_section():
    """002 CR-03：id 錨點為行進方向下游端的交流道區間；北向取里程小的一端。"""
    assert _id((board("1", "N", 108.5), "國1北向106-100K壅塞")) == event_id(
        "congestion", "1", "N", None, "新竹系統~頭份")
    assert _id((board("1", "S", 20.0), "國1南向23-27K壅塞")) == event_id(
        "congestion", "1", "S", None, "台北~三重")


def test_event_id_stable_when_queue_grows_upstream():
    """002 CR-03（handback #9）：壅塞往上游延伸（31–34K → 28–34K），下游端區間不變 → id 不變。"""
    a = _id((board("3", "S", 25.0), "國3南向32-34K壅塞"))
    b = _id((board("3", "S", 25.0), "國3南向28-34K壅塞"))
    assert a == b


def test_event_id_changes_when_downstream_end_moves_to_another_section():
    a = _id((board("3", "S", 25.0), "國3南向32-34K壅塞"))  # 安坑~中和
    b = _id((board("3", "S", 25.0), "國3南向32-37K壅塞"))  # 中和~土城
    assert a != b


def test_event_id_point_on_interchange_takes_downstream_side():
    assert _id((board("1", "N", 101.0), "國1北向99.6K事故")) == event_id("accident", "1", "N", None, "新竹~新竹系統")


def test_e10_mileage_follows_text():
    """D-8：E10 原文「國3南向39-41K」判讀為 39.0–41.0（Prototype 假資料 39.2 為湊數，以原文為準）。"""
    (ev,) = build_events(msgs((board("3", "S", 31.2), "國3南向39-41K 壅塞")), PLACES)
    assert (ev.km_from, ev.km_to) == (39.0, 41.0)


def test_event_id_stable_across_builds():
    rows = ((board("1", "N", 98.6), "國1北向96K事故 佔用內側車道"),)
    (a,) = build_events(msgs(*rows), PLACES)
    (b,) = build_events(msgs(*rows), PLACES)
    assert a.id == b.id == event_id("accident", "1", "N", None, "新竹~新竹系統")
    assert len(a.id) == 12


# ---------- 004 CR-01：「某出口壅塞」成為壅塞事件 ----------

def _status(*rows, places=PLACES):
    built = [make_message(b, t, None, places) for b, t in rows]
    return build_status([m for m in built if m is not None], places)


def test_cr01_1_exit_congestion_becomes_point_event():
    """CR-01-1：國 1 北向看板「竹北出口壅塞」→ 單點壅塞事件，里程＝竹北，摘要含「出口」，不列其他看板訊息。"""
    b = board("1", "N", 93.0)
    (ev,), messages = _status((b, "竹北出口壅塞"))
    assert (ev.category, ev.highway, ev.direction, ev.level) == ("congestion", "1", "N", None)
    assert ev.km_from == ev.km_to == PLACES["1"]["竹北"]
    assert "出口" in ev.summary
    assert [s.board_id for s in ev.sources] == [b.id]
    assert [m.event_id for m in messages] == [ev.id]  # 只剩事件來源（「已通過」用），不是其他看板訊息


def test_cr01_2_exit_congestion_with_surrounding_words():
    (ev,), _ = _status((board("1", "N", 86.0), "交通壅塞 湖口出口壅塞請小心駕駛"))
    assert (ev.category, ev.direction, ev.km_from, ev.km_to) == ("congestion", "N", 83.7, 83.7)
    assert ev.km_from == PLACES["1"]["湖口"]
    assert "出口" in ev.summary


def test_cr01_3_highway_3_exit_takes_board_direction():
    (ev,), _ = _status((board("3", "S", 33.0), "交通壅塞 中和出口壅塞請小心駕駛"))
    assert (ev.category, ev.highway, ev.direction) == ("congestion", "3", "S")
    assert ev.km_from == ev.km_to == PLACES["3"]["中和"]


def test_cr01_4_direction_word_in_text_wins():
    (ev,), _ = _status((board("1", "S", 20.0), "圓山北向出口壅塞"))
    assert (ev.direction, ev.km_from, ev.km_to) == ("N", 23.4, 23.4)
    assert ev.km_from == PLACES["1"]["圓山"]


def test_cr01_5_same_exit_on_multiple_boards_merges_without_mileage_in_id():
    """CR-01-5：同方向同層別多塊看板 → 1 件，sources 各看板；id 以交流道區間為錨點（002 R-03～R-05）。"""
    b1, b2 = board("1", "N", 93.0, bid="a"), board("1", "N", 95.0, bid="b")
    (ev,), _ = _status((b1, "竹北出口壅塞"), (b2, "交通壅塞 竹北出口壅塞請小心駕駛"))
    assert [s.board_id for s in ev.sources] == ["a", "b"]
    assert ev.id == event_id("congestion", "1", "N", None, "湖口~竹北")


@pytest.mark.parametrize("text", [
    "三重出入口壅塞",  # 出入口
    "三重北入口壅塞",  # 入口
    "圓山出口故障車",  # 障礙
    "封閉圓山北向出口",  # 施工
    # 「圓山出口 事故 壅塞」（類別為事故）：006 CR-04-4 起成為出口事故事件，見 test_cr04_4_*
    "新竹出口車多 請提早變換車道",  # 無「壅塞」
    "台北出口 回堵",  # 「回堵」不算（DEC-6）
    "三重北入 車多",  # 單字「入」
    "新竹出 壅塞",  # 單字「出」
    "三重入口 圓山出口壅塞",  # 已知限制：只取第一個命中（入口）→ 漏判
])
def test_cr01_6_counter_examples_stay_other_messages(text):
    events, messages = _status((board("1", "N", 30.0), text))
    assert events == []
    assert [(m.text, m.event_id) for m in messages] == [(text, None)]


@pytest.mark.parametrize("text", ["三重出口 車多 前方壅塞", "圓山出口無壅塞", "圓山出口壅塞解除"])
def test_cr01_known_limits_still_become_events(text):
    """Edge Cases 已知限制：沿用基準判讀（壅塞指前方、無否定判斷）仍成事件；以測試固定行為。"""
    (ev,), _ = _status((board("1", "N", 30.0), text))
    assert ev.category == "congestion" and ev.km_from == ev.km_to


def test_cr01_mileage_and_range_take_precedence():
    (ev,), _ = _status((board("1", "N", 30.0), "23K 圓山出口壅塞"))
    assert ev.km_from == ev.km_to == 23.0  # 里程優先（RE_POINT）
    (ev,), _ = _status((board("1", "S", 20.0), "內湖至圓山 圓山出口壅塞"))
    assert (ev.km_from, ev.km_to) == (17.0, 23.4)  # 「甲至乙」優先


def test_cr01_unknown_place_is_not_event():
    events, _ = _status((board("1", "N", 30.0), "不存在出口壅塞"))
    assert events == []


def test_cr01_service_area_exit_uses_place_mileage():
    """DEC-7：服務區出口壅塞同樣成事件，里程取該地點（判讀用全量地點）。"""
    places = {"1": {"基隆端": 0.0, "林口": 41.5, "中壢服務區": 55.1, "內壢": 57.0, "中壢": 62.4, "高雄端": 374.4}}
    (ev,), _ = _status((board("1", "S", 50.0), "中壢服務區出口壅塞"), places=places)
    assert (ev.category, ev.direction, ev.km_from, ev.km_to) == ("congestion", "S", 55.1, 55.1)
    assert "出口" in ev.summary


def test_cr01_7_exit_bridges_adjacent_ranges_southbound():
    """CR-01-7：南向出口單點在湖口交流道上同屬兩側區間 → 與兩段範圍併為 1 件 1 段；摘要取範圍最長者、無「出口」。"""
    rows = [(board("1", "S", 70.0, bid="r1"), "楊梅至湖口壅塞"), (board("1", "S", 85.0, bid="r2"), "湖口至新竹壅塞")]
    (ev,), _ = _status(*rows, (board("1", "S", 80.0, bid="x"), "湖口出口壅塞"))
    assert (ev.direction, ev.km_from, ev.km_to) == ("S", 69.3, 95.6)
    assert len(ev.sources) == 3
    assert [(sg.km_from, sg.km_to) for sg in ev.segments] == [(69.3, 95.6)]
    assert "出口" not in ev.summary
    # 出口看板為北向 → 方向不同，不合併
    events, _ = _status(*rows, (board("1", "N", 86.0, bid="x"), "湖口出口壅塞"))
    assert sorted(e.direction for e in events) == ["N", "S"]
    (north,) = [e for e in events if e.direction == "N"]
    assert north.km_from == north.km_to == 83.7 and "出口" in north.summary


# ---------- 006 CR-04：「某出口事故」成為事故事件（R-05）----------

PLACES_CR04 = {
    "1": {"基隆端": 0.0, "林口": 41.5, "內壢": 57.0, "中壢": 62.4, "高雄端": 374.4},
    "3": {"基隆端": 0.0, "中投": 205.0, "霧峰": 214.0, "霧峰系統": 220.0, "林邊端": 431.0},
}


def test_cr04_1_exit_accident_becomes_point_event():
    """CR-04-1：國 1 南向「交通事故 內壢出口事故請小心駕駛」→ 單點事故事件，里程＝內壢，摘要含「出口」。"""
    b = board("1", "S", 52.0)
    (ev,), messages = _status((b, "交通事故 內壢出口事故請小心駕駛"), places=PLACES_CR04)
    assert (ev.category, ev.highway, ev.direction) == ("accident", "1", "S")
    assert ev.km_from == ev.km_to == 57.0
    assert "出口" in ev.summary
    assert [s.board_id for s in ev.sources] == [b.id]
    assert [m.event_id for m in messages] == [ev.id]  # 不再是其他看板訊息


def test_cr04_2_highway_3_exit_accident_direction_from_text():
    """CR-04-2：國 3 看板「國3 北向霧峰出口外線事故」→ 國 3 北向事故事件，里程＝霧峰。"""
    (ev,), _ = _status((board("3", "N", 218.0), "國3 北向霧峰出口外線事故"), places=PLACES_CR04)
    assert (ev.category, ev.highway, ev.direction) == ("accident", "3", "N")
    assert ev.km_from == ev.km_to == 214.0


def test_cr04_3_same_exit_accident_on_multiple_boards_merges():
    """CR-04-3：同方向同層別多塊看板 → 1 件，sources 列各看板（002 R-03～R-05）。"""
    b1, b2 = board("1", "S", 50.0, bid="a"), board("1", "S", 53.0, bid="b")
    (ev,), _ = _status((b1, "交通事故 內壢出口事故請小心駕駛"), (b2, "內壢出口事故"), places=PLACES_CR04)
    assert ev.category == "accident"
    assert [s.board_id for s in ev.sources] == ["a", "b"]


def test_cr04_4_former_counter_example_becomes_accident_event():
    """CR-04-4：推翻 004 CR-01-6 反例「圓山出口 事故 壅塞」（類別為事故）→ 圓山出口事故事件（DEC-5）。"""
    (ev,), _ = _status((board("1", "N", 30.0), "圓山出口 事故 壅塞"))
    assert ev.category == "accident"
    assert ev.km_from == ev.km_to == PLACES["1"]["圓山"]


@pytest.mark.parametrize("text", [
    "三重出入口事故",  # 出入口
    "三重北入口事故",  # 入口
    "圓山出口故障車",  # 障礙
    "事故使用1968App通報",  # 未命中出口
    "擺放故障標誌 遠離二次事故",  # 未命中出口
    "封閉圓山北向出口",  # 施工
    "圓山出口故障車 請擺放故障標誌遠離二次事故",  # CR-04-7：「事故」只出現在「二次事故」（DEC-10）
])
def test_cr04_5_and_7_counter_examples_stay_other_messages(text):
    events, messages = _status((board("1", "N", 30.0), text))
    assert events == []
    assert [(m.text, m.event_id) for m in messages] == [(text, None)]


def test_cr04_6_exit_congestion_unchanged():
    """CR-04-6：004 CR-01 出口壅塞情境維持基準（上方 test_cr01_* 全數維持通過）；此處補驗出口壅塞與事故不合併。"""
    b = board("1", "S", 52.0)
    events, _ = _status((b, "內壢出口壅塞"), (b, "內壢出口事故"), places=PLACES_CR04)
    assert sorted(e.category for e in events) == ["accident", "congestion"]
    assert all(e.km_from == e.km_to == 57.0 for e in events)


def test_cr04_8_type_label_counts_for_accident_word():
    """CR-04-8：字首標籤「交通事故」計入 R-05 (c) → 「交通事故 圓山出口故障車請小心」成為圓山出口事故事件。"""
    (ev,), _ = _status((board("1", "N", 30.0), "交通事故 圓山出口故障車請小心"))
    assert ev.category == "accident"
    assert ev.km_from == ev.km_to == PLACES["1"]["圓山"]


# ---------- Source ----------

def test_sources_carry_board_position_and_level():
    (ev,) = build_events(msgs((board("1", "S", 28.0, elevated=True), "汐五高架南向30.5K事故 佔用外側車道")), PLACES)
    (src,) = ev.sources
    assert (src.board_direction, src.board_level, src.board_km) == ("S", "elevated", 28.0)
    assert src.text == "汐五高架南向30.5K事故 佔用外側車道"
    assert ev.level == "elevated"


# ---------- OtherMessage（FR-006、D-6）----------

def test_other_messages_only_five_categories_and_not_other_highway():
    rows = msgs(
        (board("1", "N", 98.6), "國1北向96K事故 佔用內側車道"),
        (board("1", "N", 101.3), "新竹出口車多 請提早變換車道"),
        (board("1", "N", 103.0), "國3南向31-34K壅塞 車速20以下"),
        (board("1", "N", 105.0), "天雨路滑 減速慢行"),
        (board("1", "N", 109.0), "往新竹 8分鐘"),
        (board("1", "N", 98.0), "請勿疲勞駕駛"),
        (board("3", "S", 29.5), "注意車距 減速慢行"),
        (board("3", "S", 30.6), "注意側風 減速慢行"),
    )
    events, messages = build_status(rows, PLACES)
    texts = [m.text for m in messages]
    assert texts == [
        "國1北向96K事故 佔用內側車道", "新竹出口車多 請提早變換車道", "天雨路滑 減速慢行", "注意側風 減速慢行",
    ]
    by_text = {m.text: m for m in messages}
    assert by_text["國1北向96K事故 佔用內側車道"].event_id == events[0].id
    assert by_text["新竹出口車多 請提早變換車道"].event_id is None
    assert by_text["注意側風 減速慢行"].category == "weather"
    m = by_text["天雨路滑 減速慢行"]
    assert (m.board_id, m.highway, m.direction, m.level, m.km) == ("b-1-N-105.0", "1", "N", None, 105.0)


def test_make_message_skips_empty_text():
    assert make_message(board("1", "N", 1.0), "  (圖) ", None, PLACES) is None


# ---------- 性質 ----------

ROWS = st.lists(
    st.tuples(
        st.sampled_from(["1", "3"]), st.sampled_from(["N", "S"]), st.integers(0, 60),
        st.sampled_from(["事故", "壅塞", "施工", "散落物", "強風"]), st.integers(0, 60), st.integers(0, 60),
    ),
    max_size=12,
)


@given(ROWS)
def test_build_events_properties(rows):
    built = msgs(*[
        (board(hw, d, float(bkm)), f"國{hw}{'北' if d == 'N' else '南'}向{a}-{b}K{word}")
        for hw, d, bkm, word, a, b in rows
    ])
    events, messages = build_status(built, PLACES)
    # 每則成為事件的訊息恰屬一個事件；sources 總數＝成為事件的訊息數
    assert sum(len(e.sources) for e in events) == sum(1 for m in messages if m.event_id is not None)
    ids = {e.id for e in events}
    assert len(ids) == len(events)  # id 唯一（002 CR-03：各組區間互斥）
    assert {m.event_id for m in messages if m.event_id} <= ids
    # 002 CR-03：同 (category, highway, level, direction) 的事件不共享交流道區間（同區間至多 1 張卡）
    for i, a in enumerate(events):
        for b in events[i + 1:]:
            if (a.category, a.highway, a.level, a.direction) == (b.category, b.highway, b.level, b.direction):
                stops = menu_stops(PLACES[a.highway])
                assert not (sections_of(stops, a.km_from, a.km_to) & sections_of(stops, b.km_from, b.km_to))
    for e in events:
        assert e.sources
        # 002 R-07：各段依行進方向、互不重疊相接，首尾即整體起迄
        assert e.segments and (e.segments[0].km_from, e.segments[-1].km_to) == (e.km_from, e.km_to)
        los = sorted(min(sg.km_from, sg.km_to) for sg in e.segments)
        his = sorted(max(sg.km_from, sg.km_to) for sg in e.segments)
        assert all(his[i] < los[i + 1] for i in range(len(los) - 1))
        lo, hi = sorted((e.km_from, e.km_to))
        # 同 (category, highway, level, direction) 的範圍事件彼此不重疊
        for o in events:
            if o is e or (o.category, o.highway, o.level, o.direction) != (e.category, e.highway, e.level, e.direction):
                continue
            olo, ohi = sorted((o.km_from, o.km_to))
            if lo != hi and olo != ohi:
                assert ohi < lo or olo > hi


# ---------- 005 CR-01：撤回別名施工定位（R-01）----------

def test_005_cr01_1_live_two_boards_not_event():
    """CR-01-1（RPT-1）：國 1 南向平面看板 22.55K、18.25K 兩則 live 原文 → 無事件，兩則皆列其他看板訊息。

    判讀不出里程／區間／交流道地名的施工訊息不成事件（001 FR-006），不論是否含周邊道路名稱。
    """
    events, messages = _status(
        (board("1", "S", 22.55, bid="CMS-N1-S-22.550-M"), "濱江街往建國高架封閉施工"),
        (board("1", "S", 18.25, bid="CMS-N1-S-18.250-M"), "施工維護 濱江街往建國高架封閉施工"),
    )
    assert events == []
    assert sorted((m.board_id, m.event_id) for m in messages) == [
        ("CMS-N1-S-18.250-M", None), ("CMS-N1-S-22.550-M", None)]


# ---------- 006 CR-02：無 K 區間後接車道詞（R-02）----------

def test_006_cr02_1_surface_board_range_without_k_merges():
    """CR-02-1（RPT-1）：非高架看板「32至34內2線施工」判 32–34，依 D-5 j 為平面，與「平面32-34K…」合併。"""
    events, messages = build_status(msgs(
        (board("1", "S", 23.6, bid="s1"), "32至34內2線施工"),
        (board("1", "S", 20.0, bid="s2"), "平面32-34K內2 線施工"),
        ranges=ELEVATED), PLACES)
    (ev,) = events
    assert (ev.category, ev.level, ev.km_from, ev.km_to) == ("work", "surface", 32.0, 34.0)
    assert len(ev.sources) == 2
    assert all(m.event_id == ev.id for m in messages)


def test_006_cr02_7_elevated_board_becomes_separate_elevated_event():
    """CR-02-7（RPT-1、DEC-9）：高架看板未寫層別 → 推定高架，與平面事件分開成 2 件。"""
    events, _ = build_status(msgs(
        (board("1", "S", 23.6, elevated=True, bid="CMS-N1-S-23.600-M"), "32至34內2線施工"),
        (board("1", "S", 20.0, bid="s2"), "平面32-34K內2 線施工"),
        ranges=ELEVATED), PLACES)
    assert sorted((e.level, e.km_from, e.km_to, len(e.sources)) for e in events) == [
        ("elevated", 32.0, 34.0, 1), ("surface", 32.0, 34.0, 1)]


# ---------- 006 CR-03：層別判定（R-03、R-04）----------

def test_006_cr03_1_detour_sentence_surface_merges_with_surface_event():
    """CR-03-1（RPT-1、DEC-3）：高架看板「平面…改走高架」判平面，與南向平面 67K 訊息合併為 1 件。"""
    events, messages = build_status(msgs(
        (board("1", "S", 60.0, elevated=True, bid="h1"), "平面67-69K外線 施工壅塞改走高架"),
        (board("1", "S", 62.0, bid="s1"), "(國1)南向平面67k 施工壅塞 請改道"),
        ranges=ELEVATED), PLACES)
    (ev,) = events
    assert (ev.category, ev.level, ev.direction, ev.km_from, ev.km_to) == ("congestion", "surface", "S", 67.0, 69.0)
    assert len(ev.sources) == 2
    assert ev.summary == "外線改走高架"  # CR-03-2
    assert all(m.event_id == ev.id for m in messages)


def test_006_cr03_5_elevated_board_outside_elevated_range_not_elevated():
    """CR-03-5（RPT-1、DEC-4）：高架看板「11至8壅塞」與高架段（正式站 12.1–70.5K）不重疊 → 層別 None，
    與「國1 北向11-8K…」合併為 1 件。"""
    ranges = ((12.1, 70.5),)
    m = make_message(board("1", "N", 14.5, elevated=True), "11至8壅塞", None, PLACES, ranges)
    assert m is not None and m.where is not None
    assert (m.where.level, m.where.level_source) == (None, "none")
    (ev,) = build_events(msgs(
        (board("1", "N", 14.5, elevated=True), "11至8壅塞"),
        (board("1", "N", 16.0), "國1 北向11-8K壅塞車速40以下"),
        ranges=ranges), PLACES)
    assert (ev.level, ev.direction, ev.km_from, ev.km_to, len(ev.sources)) == (None, "N", 11.0, 8.0, 2)


def test_006_cr03_6_elevated_board_overlapping_range_stays_elevated():
    """CR-03-6（DEC-4）：旗標推定的高架不被 D-5 j 推成平面。"""
    m = make_message(board("1", "S", 18.0, elevated=True), "20-25K壅塞", None, PLACES, ELEVATED)
    assert m is not None and m.where is not None
    assert (m.where.level, m.where.level_source) == ("elevated", "board")
    (ev,) = build_events([m], PLACES)
    assert ev.level == "elevated"


def test_006_cr03_6_prefixed_text_on_elevated_board_not_flagged():
    """原文寫了道路（「國1 …」）不套看板旗標，依 D-5 j 判平面（原 interpret 的「無國道前綴」條件）。"""
    m = make_message(board("1", "S", 18.0, elevated=True), "國1 20-25K壅塞", None, PLACES, ELEVATED)
    assert m is not None and m.where is not None
    assert (m.where.level, m.where.level_source) == ("surface", "none")


def test_006_cr03_8_elevated_board_without_ranges_keeps_baseline():
    """CR-03-8（DEC-4）：沒有高架段資料時沿用基準（推定高架），高架段外的里程亦同。"""
    for text in ("20-25K壅塞", "11至8壅塞"):
        m = make_message(board("1", "N", 14.5, elevated=True), text, None, PLACES, ())
        assert m is not None and m.where is not None
        assert (m.where.level, m.where.level_source) == ("elevated", "board")


def test_006_cr03_board_flag_other_highways_unchanged():
    """國 1 以外的國道沒有高架段，看板高架旗標規則不受影響（Edge Case）。"""
    m = make_message(board("3", "S", 26.0, elevated=True), "前方30K 事故", None, PLACES, ELEVATED)
    assert m is not None and m.where is not None
    assert m.where.level == "elevated"


# ---------- 008：共用事件候選與「只合併相接路段」（FR-010；research R-5）----------
# 抽出的 event_candidates 必須與 build_status 原本的 list comprehension 逐項相同（web 輸出不變，SC-005）；
# merge_contiguous＝merge_candidates(cands, stops={})：只依範圍重疊或端點相同遞移合併，不依交流道區間。

def _v7_messages():
    """prototype-v7（含 late 事件）全部看板訊息，判讀方式同 StatusService.interpret_live。"""
    import asyncio

    from app.domain.places import load_places
    from app.domain.polylines import elevated_ranges, load_polylines
    from app.infrastructure.fake_tdx import FakeTdxTransport
    from app.infrastructure.tdx_adapters import parse_cms_live, parse_cms_static, parse_sections, parse_vds

    t = FakeTdxTransport(include_late=True)

    async def fetch_all():
        return [await t.fetch(name) for name in ("cms_static", "section", "vd_static", "cms_live")]

    cms_static, section, vd_static, cms_live = asyncio.run(fetch_all())
    boards = parse_cms_static(cms_static)
    places = load_places(parse_sections(section))
    ranges = tuple(elevated_ranges(load_polylines(parse_vds(vd_static), boards.values())))
    live = parse_cms_live(cms_live, boards)
    out = [m for r in live.records if (m := make_message(r.board, r.text, r.type, places, ranges)) is not None]
    return out, places


def _reference_candidates(ms):
    """build_status 抽出前的 list comprehension（原樣保留作為對照）。"""
    from app.domain.events import Candidate, is_event_candidate

    return [
        Candidate(m.category, m.where.highway, m.where.level, m.where.direction, m.where.km_from, m.where.km_to,
                  m.where.place, m.text, i)
        for i, m in enumerate(ms)
        if is_event_candidate(m) and m.where is not None
    ]


def test_008_fr010_event_candidates_equal_original_comprehension_on_v7():
    from app.domain.events import event_candidates

    ms, _ = _v7_messages()
    expected = _reference_candidates(ms)
    assert expected, "prototype-v7 應有事件候選"
    assert event_candidates(ms) == expected


def _cand(km_from: float, km_to: float, member: int, text: str = "施工", direction: str | None = "S",
          category: str = "work", highway: str = "5", level=None):
    from app.domain.events import Candidate

    return Candidate(category, highway, level, direction, km_from, km_to, None, text, member)


def _spans(groups) -> list[tuple[float, float]]:
    return sorted((g.km_from, g.km_to) for g in groups)


def test_008_us1_10_contiguous_endpoint_touching_merges():
    """US1-10：同方向 45–50K 與 50–53K 端點相同 → 併為一件 45→53。"""
    from app.domain.events import merge_contiguous

    (g,) = merge_contiguous([_cand(45, 50, 0), _cand(50, 53, 1)])
    assert (g.km_from, g.km_to) == (45, 53)
    assert sorted(g.members) == [0, 1]


def test_008_us1_10_contiguous_gap_splits():
    """US1-10：45–50K 與 50.1–53K 有間隔 → 兩件。"""
    from app.domain.events import merge_contiguous

    assert _spans(merge_contiguous([_cand(45, 50, 0), _cand(50.1, 53, 1)])) == [(45, 50), (50.1, 53)]


def test_008_us1_1_contiguous_disjoint_ranges_split():
    """US1-1：45–50K 與 51–53K 不相連 → 兩件，各自只含該段的成員。"""
    from app.domain.events import merge_contiguous

    groups = sorted(merge_contiguous([_cand(45, 50, 0), _cand(51, 53, 1)]), key=lambda g: g.km_from)
    assert [(g.km_from, g.km_to, g.members) for g in groups] == [(45, 50, [0]), (51, 53, [1])]


def test_008_fr010_contiguous_merge_is_transitive_and_northbound_descending():
    """008 FR-010：重疊或端點相同遞移合併（45–50、52–55 經 50–52 相連）；北向里程依行進方向遞減。"""
    from app.domain.events import merge_contiguous

    (g,) = merge_contiguous([_cand(45, 50, 0, direction="N"), _cand(52, 55, 1, direction="N"),
                             _cand(50, 52, 2, direction="N")])
    assert (g.km_from, g.km_to) == (55, 45)
    assert sorted(g.members) == [0, 1, 2]


def test_008_fr010_contiguous_keeps_merge_key():
    """008 FR-010：類別、國道、方向、層別不同者不合併（沿用既有合併鍵）。"""
    from app.domain.events import merge_contiguous

    groups = merge_contiguous([
        _cand(45, 50, 0), _cand(46, 49, 1, category="congestion"), _cand(46, 49, 2, direction="N"),
        _cand(46, 49, 3, highway="3"), _cand(46, 49, 4, level="surface"),
    ])
    assert len(groups) == 5


def test_008_fr010_point_inside_range_joins():
    """008 FR-010：單點落在範圍內視為重疊。"""
    from app.domain.events import merge_contiguous

    (g,) = merge_contiguous([_cand(45, 50, 0), _cand(47, 47, 1)])
    assert (g.km_from, g.km_to) == (45, 50)


def test_008_us1_1_same_candidates_web_merges_agent_splits():
    """US1-1：國 5 南向 45–50K 外線施工與 51–53K 內側封閉同在羅東–蘇澳區間：
    web（merge_candidates＋menu_stops，002 CR-03）併為一件；merge_contiguous 分為兩件、原文各屬其段。"""
    from app.domain.events import event_candidates, merge_candidates, merge_contiguous
    from tests.agent_places import AGENT_PLACES

    ms = [make_message(board("5", "S", 44.0), "國5 南向45- 50K外線施工 請小心駕駛", None, AGENT_PLACES),
          make_message(board("5", "S", 50.5), "51-53K內側封閉", None, AGENT_PLACES)]
    assert all(m is not None for m in ms)
    cands = event_candidates(ms)  # type: ignore[arg-type]
    assert len(cands) == 2

    stops = {hw: menu_stops(t) for hw, t in AGENT_PLACES.items()}
    (web,) = merge_candidates(cands, stops)
    assert (web.km_from, web.km_to) == (45, 53)

    agent = sorted(merge_contiguous(cands), key=lambda g: g.km_from)
    assert [(g.km_from, g.km_to) for g in agent] == [(45, 50), (51, 53)]
    assert [[ms[i].text for i in g.members] for g in agent] == [["國5 南向45- 50K外線施工 請小心駕駛"],
                                                                ["51-53K內側封閉"]]


def test_008_fr010_build_status_unchanged_on_v7():
    """SC-005：build_status 改呼叫 event_candidates 後，v7 的事件與其他訊息與以參考候選重算者相同。"""
    from app.domain.events import merge_candidates

    ms, places = _v7_messages()
    events, _ = build_status(ms, places)
    stops = {hw: menu_stops(t) for hw, t in places.items()}
    groups = merge_candidates(_reference_candidates(ms), stops)
    assert [(e.category, e.highway, e.direction, e.km_from, e.km_to, e.text) for e in events] == \
        [(g.category, g.highway, g.direction, g.km_from, g.km_to, g.text) for g in groups]
