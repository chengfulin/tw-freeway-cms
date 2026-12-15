"""T016：與舊 freeway_cms.py 的差分測試（SC-005；spec 偏離 D-5、research R-3）。

(1) 讀已提交的 legacy_expected.json（T007 產出）比對新 classify／interpret／build_events／near_places／
    parse_mile。**期望檔缺檔即失敗、不得 skip。**
(2) 設環境變數 LEGACY_FREEWAY_CMS_PATH 時，以 hypothesis 產生看板文字即時比對新舊 classify／interpret；
    未設時僅此部分 skip。

新舊差異只能由 KNOWN_DEVIATIONS 逐條排除（每條註明 D-5 子項）；表外差異一律失敗。
interpret 的新欄位 place_only／other_highway／level_source／road_in_text 為新增旗標，比對時以舊形狀（不含旗標）比較。
舊 interpret 的看板高架旗標推定在新版移到 make_message（006 R-04，events.apply_board_level），比對 interpret 時
先套用 apply_board_level 再比較。
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from types import ModuleType

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from app.domain.classify import classify
from app.domain.events import (
    Candidate,
    apply_board_level,
    build_events,
    make_message,
    merge_candidates,
    travel_order,
)
from app.domain.interpret import interpret
from app.domain.mileage import norm_text, parse_mile
from app.domain.models import EVENT_CATEGORIES, Board, Where
from app.domain.places import menu_stops, near_places

EXPECTED_PATH = Path(__file__).resolve().parent / "legacy_expected.json"
LEGACY_CATS = ("incident", "congestion", "work")  # 舊 load_live 只對這三類判讀位置
LEVEL_TO_LEGACY = {"elevated": "高架", "surface": "平面", None: None}
# 國 1 高架段里程範圍：與 gen_legacy_expected.py 合成的汐五／五楊高架折線（11.7–69.3 km）一致
ELEVATED_RANGES = ((11.7, 69.3),)

# ---------- 已登記差異（spec 偏離 D-5；research R-3）----------

KNOWN_DEVIATIONS: dict[str, tuple[str, str]] = {
    "classify.incident_split": (
        "D-5 b", "舊 incident 拆為 accident（事故、火燒車、車禍）與 obstacle（散落物、掉落物、故障車）"),
    "classify.travel_time_minutes": (
        "D-5 f", "旅行時間另認「往某地／甲-乙 n分鐘、n分」結尾句型"),
    "classify.weather_keywords": (
        "D-5 c", "新增天候詞組（豪雨、起霧、大霧、陣風、颱風、路滑…）判為天候；不用裸字「霧」「風」「雨」"
                 "（research R-3 天候／宣導分界；D-6 宣導不出）"),
    "event.weather_located": (
        "D-5 c", "天候也判讀位置；判得出里程者成為天候事件（舊檔天候不成事件）"),
    "event.place_only": (
        "D-5 d", "只命中單一出入口的訊息不成事件（舊檔以交流道里程成為單點事件）；004 R-01 起，"
                 "壅塞類、命中單一「出口」且全文含「壅塞」者成事件，006 R-05 起，事故類、命中單一「出口」且"
                 "去除「二次事故」後全文仍含「事故」者成事件，皆與舊檔一致，不在此差異內"),
    "event.other_highway": (
        "D-5 e", "內容講別條國道（或國道支線）的訊息不成事件（舊檔成為該國道事件）"),
    "event.level_surface": (
        "D-5 j", "國 1 看板訊息未寫層別、事件里程與高架段重疊者判為平面（舊檔層別為 None）；不看看板是否高架"),
    "event.segment_merge": (
        "002 CR-03", "同類型、同國道、同方向、同層別且涵蓋同一交流道區間者合併（含單點事件）；"
                     "舊檔只併範圍重疊、單點不併"),
    "event.travel_order": (
        "D-5 k", "事件 km_from／km_to 依行進方向排序（北／西向遞減，南／東向與雙向遞增）；舊檔保留首筆原文順序"),
    "interpret.level_detour_first": (
        "006 R-03", "層別判讀先忽略改走句（改走高架／平面／汐五高架／五楊高架），兩層別詞取先出現者"
                    "（舊檔有「高架」即判高架）"),
    "interpret.board_level_overlap": (
        "006 R-04", "高架看板、原文未寫層別與道路時的旗標推定：國 1 看板有高架段資料時，事件里程須與高架段重疊才判高架"
                    "（舊檔一律推定高架）；推定移到 make_message（apply_board_level）"),
}

RE_ACCIDENT = re.compile(r"事故|火燒車|車禍")
RE_OBSTACLE = re.compile(r"散落物|掉落物|故障車")
RE_TRAVEL_NEW = re.compile(
    r"(?:往[一-鿿]+|[一-鿿]+\s*[-~]\s*[一-鿿]+)\s*\d+\s*分(?:鐘)?\s*$")
# 新 classify 比舊檔多認的天候詞組（舊檔已有：天候、天侯、天雨、雨中、雨天、濕滑、溼滑、濃霧、強風、側風）
RE_WEATHER_NEW = re.compile(r"大雨|豪雨|暴雨|下雨|降雨|陣雨|雷雨|起霧|大霧|霧區|陣風|颱風|路滑")


def explain_classify(text: str, type_: str | None, old: str, new: str) -> str | None:
    """新舊 classify 不同時，回傳能解釋此差異的 KNOWN_DEVIATIONS 鍵；解釋不了回 None。"""
    if old == "incident" and new == ("accident" if RE_ACCIDENT.search(text) else "obstacle") \
            and (RE_ACCIDENT.search(text) or RE_OBSTACLE.search(text)):
        return "classify.incident_split"
    if new == "travel_time" and type_ != "1" and RE_TRAVEL_NEW.search(text):
        return "classify.travel_time_minutes"
    if old == "advisory" and new == "weather" and RE_WEATHER_NEW.search(text):
        return "classify.weather_keywords"
    return None


def adjusted_category(text: str, type_: str | None, old: str) -> str:
    """舊分類套用 D-5 b／f 與 R-3 天候分界後的期望新分類（只用登記差異推導，不呼叫新 classify）。"""
    if type_ == "1" or old == "travel_time":
        return "travel_time"
    if RE_TRAVEL_NEW.search(text):
        return "travel_time"
    if old == "incident":
        return "accident" if RE_ACCIDENT.search(text) else "obstacle"
    if old == "advisory" and RE_WEATHER_NEW.search(text):
        return "weather"
    return old


def legacy_surface(w: dict, board_road: str) -> bool:
    """D-5 j 套用條件（以舊判讀結果推導）：國 1 看板、國 1、層別 None、里程與高架段重疊。"""
    if board_road != "1" or w["road"] != "1" or w["level"] is not None or w["km_from"] is None:
        return False
    lo, hi = sorted((w["km_from"], w["km_to"]))
    return any(lo <= r_hi and hi >= r_lo for r_lo, r_hi in ELEVATED_RANGES)


RE_LEGACY_ROAD = re.compile(r"(國|台|快)\s*(\d+)\s*(甲|乙)?")  # 舊檔 RE_ROAD
RE_DETOUR = re.compile(r"改走(?:(?:汐五|五楊)?高架|平面)")


def explain_interpret(text: str, b: dict, old: dict, new: dict) -> str | None:
    """新舊 interpret（新版已套 apply_board_level）只差層別時，回傳能解釋的 KNOWN_DEVIATIONS 鍵；否則 None。"""
    if {k: v for k, v in old.items() if k != "level"} != {k: v for k, v in new.items() if k != "level"}:
        return None
    if old["road"] == "1" and (RE_DETOUR.search(text) or ("高架" in text and "平面" in text)):
        rest = RE_DETOUR.sub(" ", text)
        hits = sorted((i, w) for w in ("高架", "平面") if (i := rest.find(w)) >= 0)
        want = hits[0][1] if hits else None
        if new["level"] == want and old["level"] != want:
            return "interpret.level_detour_first"
    if old["level"] == "高架" and new["level"] is None and b["elevated"] and b["road"] == "1" \
            and not RE_LEGACY_ROAD.search(text) and old["km_from"] is not None:
        lo, hi = sorted((old["km_from"], old["km_to"]))
        if not any(lo <= r_hi and hi >= r_lo for r_lo, r_hi in ELEVATED_RANGES):
            return "interpret.board_level_overlap"
    return None


def legacy_place_only(w: dict) -> bool:
    return w["place"] is not None and "至" not in w["place"]


def legacy_exit_congestion(w: dict, text: str, cat: str) -> bool:
    """出口事件（以舊判讀結果與原文推導）：單一地名緊接（可夾方向字）「出口」，且
    004 R-01：壅塞類、全文含「壅塞」，或 006 R-05：事故類、去除「二次事故」後全文仍含「事故」。

    地名與壅塞類別取自舊工具判讀（獨立推導）；「是不是出口」的判定與產品碼 `match_places` 同規則，
    且以指定地名搜尋（產品碼取第一個命中），此部分不具獨立性。
    """
    if not legacy_place_only(w):
        return False
    if not ((cat == "congestion" and "壅塞" in text)
            or (cat == "accident" and "事故" in text.replace("二次事故", ""))):
        return False
    core = re.escape(re.sub(r"(交流道|系統|端)$", "", w["place"]))
    m = re.search(rf"{core}(?:交流道|系統)?[南北東西]?向?(出入口|出口|入口|出|入)", text)
    return m is not None and m.group(1) == "出口"


def legacy_other_highway(w: dict, board_road: str) -> bool:
    """舊 interpret 的 road_label 為「國N」「國N甲」等：講的是別條國道（或支線）。"""
    label = w["road_label"]
    return label.startswith("國") and label != "國" + board_road


# ---------- 輔助 ----------

def load_expected() -> dict:
    if not EXPECTED_PATH.is_file():
        pytest.fail(f"缺少期望檔 {EXPECTED_PATH.name}（T007 產出），不得 skip")
    return json.loads(EXPECTED_PATH.read_text(encoding="utf-8"))


EXPECTED = load_expected() if EXPECTED_PATH.is_file() else None


def expected() -> dict:
    return EXPECTED if EXPECTED is not None else load_expected()


def to_board(b: dict, bid: str = "x") -> Board:
    return Board(id=bid, highway=b["road"], elevated=b["elevated"], direction=b["dir"], km=b["km"],
                 mainline=True, lat=0.0, lon=0.0)


def legacy_shape(w: Where) -> dict:
    return {"road": w.highway, "road_label": w.road_label, "level": LEVEL_TO_LEGACY[w.level],
            "dir": w.direction, "km_from": w.km_from, "km_to": w.km_to, "place": w.place}


def group_places(name: str) -> dict[str, dict[str, float]]:
    data = expected()
    if name == "tdx_samples":
        rel = data["_inputs"]["tdx_samples"]["dir"]
        repo = Path(__file__).resolve().parents[3]
        body = json.loads((repo / rel / "section.json").read_text(encoding="utf-8"))
        from app.domain.models import SectionRecord
        from app.domain.places import load_places
        recs = next(v for k, v in body.items()
                    if not k.startswith("_") and isinstance(v, list) and v and isinstance(v[0], dict))
        return load_places([
            SectionRecord(road_id=str(r["RoadID"]), road_name=str(r["RoadName"]),
                          start_name=(r.get("RoadSection") or {}).get("Start") or "",
                          end_name=(r.get("RoadSection") or {}).get("End") or "",
                          start_mile=(r.get("SectionMile") or {}).get("StartKM"),
                          end_mile=(r.get("SectionMile") or {}).get("EndKM"))
            for r in recs
        ])
    hw = json.loads((Path(__file__).resolve().parents[3] / "fixtures" / "prototype-v3" / "hw.json")
                    .read_text(encoding="utf-8"))["data"]
    return {k: {n: float(km) for n, km in v["ic"]} for k, v in hw.items()}


GROUPS = ("fixture", "tdx_samples", "boundary")


# ---------- (1) 期望檔比對 ----------

def test_expected_file_exists_and_has_all_sections():
    data = expected()
    assert set(data["groups"]) == set(GROUPS)
    assert data["parse_mile"] and data["near_places_extra"]


def test_parse_mile_matches_legacy():
    for case in expected()["parse_mile"]:
        assert parse_mile(case["input"]) == case["result"], case


@pytest.mark.parametrize("group", GROUPS)
def test_norm_text_matches_legacy(group):
    for case in expected()["groups"][group]["cases"]:
        assert norm_text(case["raw"]) == case["text"], case["id"]


@pytest.mark.parametrize("group", GROUPS)
def test_near_places_matches_legacy(group):
    """舊事件的最近交流道；tdx_samples 組的交流道表由新 load_places 自樣本建立（同舊 road_of／parse_mile 規則）。"""
    places = group_places(group)
    for ev, near in zip(expected()["groups"][group]["build_events"], expected()["groups"][group]["near_places"],
                        strict=True):
        assert near["road"] == ev["road"]
        a, b = near_places(places.get(ev["road"], {}), ev["km_from"], ev["km_to"])
        got = None if a is None else (a if b is None else f"{a}–{b}")
        assert got == near["result"], (group, ev)


@pytest.mark.parametrize("group", GROUPS)
def test_classify_matches_legacy_except_known_deviations(group):
    unexplained = []
    for case in expected()["groups"][group]["cases"]:
        new = classify(case["text"], case["type"])
        if new != case["classify"]:
            key = explain_classify(case["text"], case["type"], case["classify"], new)
            if key is None:
                unexplained.append((case["id"], case["text"], case["classify"], new))
    assert unexplained == []


def interpret_with_board_level(text: str, b: Board, places: dict[str, dict[str, float]]) -> Where:
    """舊 interpret 的對應：新 interpret＋看板高架旗標推定（006 R-04 移到 make_message）。"""
    return apply_board_level(b, interpret(text, b, places), ELEVATED_RANGES)


@pytest.mark.parametrize("group", GROUPS)
def test_interpret_matches_legacy(group):
    """含旗標推定後須與舊檔逐欄相同；boundary HAND:B22「前方30.5K事故」（高架看板）在高架段內，維持高架。"""
    places = group_places(group)
    for case in expected()["groups"][group]["cases"]:
        w = interpret_with_board_level(case["text"], to_board(case["board"]), places)
        assert legacy_shape(w) == case["interpret"], case["id"]


@pytest.mark.parametrize("group", GROUPS)
def test_merge_port_reproduces_legacy_build_events(group):
    """合併演算法移植：以舊分類與舊判讀結果餵新 merge_candidates，須逐欄重現舊 build_events。
    km 以 (lo, hi) 比較：舊檔保留首筆原文順序，新版依行進方向排序（D-5 k，另驗新順序）。"""
    cands = []
    for case in expected()["groups"][group]["cases"]:
        w = case["interpret"]
        if case["classify"] not in LEGACY_CATS or not w["road"] or w["km_from"] is None:
            continue
        cands.append(Candidate(category=case["classify"], highway=w["road"], level=w["level"], direction=w["dir"],
                               km_from=w["km_from"], km_to=w["km_to"], place=w["place"], text=case["text"],
                               member=case["id"]))
    groups = merge_candidates(cands)
    got = [
        {"category": g.category, "road": g.highway, "level": g.level, "dir": g.direction,
         "km": sorted((g.km_from, g.km_to)), "place": g.place, "text": g.text, "boards": len(g.members),
         **({"merged": g.merged} if g.merged > 1 else {})}
        for g in groups
    ]
    want = [{**{k: v for k, v in ev.items() if k not in ("km_from", "km_to")},
             "km": sorted((ev["km_from"], ev["km_to"]))}
            for ev in expected()["groups"][group]["build_events"]]
    assert got == want
    for g in groups:  # D-5 k
        assert (g.km_from, g.km_to) == travel_order(g.direction, g.km_from, g.km_to)


@pytest.mark.parametrize("group", GROUPS)
def test_build_events_matches_legacy_except_known_deviations(group):
    """舊輸出套用 KNOWN_DEVIATIONS（D-5 b／c／d／e／f／j／k、R-3）後的事件，
    須等於新管線（新 classify＋interpret＋build_events）的事件。"""
    places = group_places(group)
    cases = expected()["groups"][group]["cases"]
    used: Counter[str] = Counter()
    cands = []
    for case in cases:
        w, board_road = case["interpret"], case["board"]["road"]
        cat = adjusted_category(case["text"], case["type"], case["classify"])
        if cat not in EVENT_CATEGORIES or w["km_from"] is None:
            continue
        if cat == "weather":
            used["event.weather_located"] += 1
        if legacy_other_highway(w, board_road) or (w["road"] and w["road"] != board_road):
            used["event.other_highway"] += 1
            continue
        if not w["road"]:
            continue
        if legacy_place_only(w) and not legacy_exit_congestion(w, case["text"], cat):
            used["event.place_only"] += 1
            continue
        level = w["level"]
        if legacy_surface(w, board_road):
            used["event.level_surface"] += 1
            level = "平面"
        cands.append(Candidate(category=cat, highway=w["road"], level=level, direction=w["dir"],
                               km_from=w["km_from"], km_to=w["km_to"], place=w["place"], text=case["text"],
                               member=case["id"]))
    by_member = {c.member: c for c in cands}
    stops = {hw: menu_stops(t) for hw, t in places.items()}
    new_groups = merge_candidates(cands, stops)
    old_groups = merge_candidates(cands)  # 舊合併（stops=None）為基準
    # 002 CR-03 只增不減：每個舊群整群落在同一個新群內，此已知差異不得掩蓋其他分組變化
    group_of = {m: i for i, g in enumerate(new_groups) for m in g.members}
    for g in old_groups:
        assert len({group_of[m] for m in g.members}) == 1, g.members
    if len(new_groups) != len(old_groups):
        used["event.segment_merge"] += 1
    want = []
    for g in new_groups:  # merge_candidates 已依行進方向排序（D-5 k）
        assert (g.km_from, g.km_to) == travel_order(g.direction, g.km_from, g.km_to)
        first = by_member[g.members[0]]
        if (first.km_from > first.km_to) != (g.km_from > g.km_to):  # 舊檔會保留首筆原文順序
            used["event.travel_order"] += 1
        want.append((g.category, g.highway, g.level, g.direction, g.km_from, g.km_to, g.text, len(g.members)))

    msgs = []
    for i, case in enumerate(cases):
        m = make_message(to_board(case["board"], f"b{i}"), case["raw"], case["type"], places, ELEVATED_RANGES)
        if m is not None:
            msgs.append(m)
    got = [(e.category, e.highway, LEVEL_TO_LEGACY[e.level], e.direction, e.km_from, e.km_to, e.text, len(e.sources))
           for e in build_events(msgs, places)]
    assert sorted(got, key=repr) == sorted(want, key=repr)
    assert set(used) <= set(KNOWN_DEVIATIONS)


def test_known_deviations_cover_boundary_cases():
    """邊界句確實觸發每一條登記差異（避免 KNOWN_DEVIATIONS 變成死條目）。"""
    cases = {c["id"]: c for c in expected()["groups"]["boundary"]["cases"]}
    hit = set()
    for c in cases.values():
        new = classify(c["text"], c["type"])
        if new != c["classify"]:
            hit.add(explain_classify(c["text"], c["type"], c["classify"], new))
    places = group_places("boundary")
    for cid, key in (("HAND:B01", "event.weather_located"), ("HAND:B02", "event.place_only"),
                     ("HAND:B05", "event.other_highway"), ("HAND:B25", "event.other_highway")):
        c = cases[cid]
        w = interpret(c["text"], to_board(c["board"]), places)
        if key == "event.weather_located":
            assert classify(c["text"], None) == "weather" and w.km_from is not None
        elif key == "event.place_only":
            assert w.place_only
        else:
            assert w.other_highway
        hit.add(key)
    # 期望檔邊界句未含「豪雨」類句型（已提交、不改）；此條以舊檔分類規則（無「豪雨」→ advisory）手算確認，
    # 並由 (2) hypothesis 即時比對實際觸發
    assert classify("豪雨 減速慢行", None) == "weather"
    hit.add(explain_classify("豪雨 減速慢行", None, "advisory", "weather"))
    # D-5 j：B20 以外的國 1 南向 30K 句（平面看板、未寫層別）在高架段內 → 平面
    b = to_board({"road": "1", "dir": "S", "km": 26.0, "elevated": False})
    m = make_message(b, "國1南向30K 事故", None, places, ELEVATED_RANGES)
    assert m is not None and m.where is not None and m.where.level == "surface"
    assert legacy_surface(legacy_shape(interpret("國1南向30K 事故", b, places)), "1")
    hit.add("event.level_surface")
    # D-5 k：北向原文遞增寫法 → 事件遞減
    (g,) = merge_candidates([Candidate("congestion", "1", None, "N", 100.0, 106.0, None, "t", 0)])
    assert (g.km_from, g.km_to) == (106.0, 100.0)
    hit.add("event.travel_order")
    # 002 CR-03：同交流道區間的單點事件併入範圍事件（舊規則為兩筆）
    pair = [Candidate("accident", "1", None, "S", 31.0, 34.0, None, "31-34K 事故", 0),
            Candidate("accident", "1", None, "S", 32.0, 32.0, None, "32K 事故", 1)]
    assert len(merge_candidates(pair)) == 2
    assert len(merge_candidates(pair, {"1": [("五股", 33.1), ("林口", 41.5)]})) == 1
    hit.add("event.segment_merge")
    # 006 R-03／R-04：期望檔無此類句（已提交、不改）；舊判讀以舊檔規則手算（有「高架」即高架；高架看板無前綴即高架），
    # 並由 (2) hypothesis 即時比對實際觸發 R-04
    b1 = {"road": "1", "dir": "S", "km": 26.0, "elevated": False}
    for text, old_level in (("平面30K 高架31K 壅塞", "高架"), ("平面67-69K外線 施工壅塞改走高架", "高架")):
        new = legacy_shape(interpret_with_board_level(text, to_board(b1), places))
        old = {**new, "level": old_level}
        assert new["level"] == "平面"
        hit.add(explain_interpret(text, b1, old, new))
    b2 = {"road": "1", "dir": "S", "km": 3.0, "elevated": True}
    new = legacy_shape(interpret_with_board_level("前方5K事故", to_board(b2), places))
    assert new["level"] is None and new["km_from"] == 5.0
    hit.add(explain_interpret("前方5K事故", b2, {**new, "level": "高架"}, new))
    assert hit == set(KNOWN_DEVIATIONS)


def test_exit_congestion_matches_legacy():
    """004 R-01：HAND:B03「新竹出口 車多壅塞」由不成事件改為事件，須與舊工具一致（單點、交流道里程）；
    B02（無「壅塞」）、B35（回堵）仍屬 event.place_only。"""
    cases = {c["id"]: c for c in expected()["groups"]["boundary"]["cases"]}
    places = group_places("boundary")
    old_events = expected()["groups"]["boundary"]["build_events"]
    b03 = cases["HAND:B03"]
    w = b03["interpret"]
    assert legacy_exit_congestion(w, b03["text"], adjusted_category(b03["text"], b03["type"], b03["classify"]))
    (old,) = [ev for ev in old_events if ev["text"] == b03["text"]]
    m = make_message(to_board(b03["board"]), b03["raw"], b03["type"], places, ELEVATED_RANGES)
    assert m is not None
    (ev,) = build_events([m], places)
    assert (ev.category, ev.highway, ev.direction, ev.km_from, ev.km_to, ev.text) == (
        old["category"], old["road"], old["dir"], old["km_from"], old["km_to"], old["text"])
    for cid in ("HAND:B02", "HAND:B35"):
        c = cases[cid]
        cat = adjusted_category(c["text"], c["type"], c["classify"])
        assert legacy_place_only(c["interpret"]) and not legacy_exit_congestion(c["interpret"], c["text"], cat)
        m = make_message(to_board(c["board"]), c["raw"], c["type"], places, ELEVATED_RANGES)
        assert m is not None and m.where is not None and m.where.place_only
        assert build_events([m], places) == []


def test_near_places_extra_matches_legacy():
    for case in expected()["near_places_extra"]:
        a, b = near_places(case["table"], case["km_from"], case["km_to"])
        got = None if a is None else (a if b is None else f"{a}–{b}")
        assert got == case["result"], case


# ---------- (2) hypothesis 即時比對（需 LEGACY_FREEWAY_CMS_PATH）----------

def _load_legacy() -> ModuleType | None:
    path = os.environ.get("LEGACY_FREEWAY_CMS_PATH")
    if not path or not Path(path).expanduser().is_file():
        return None
    spec = importlib.util.spec_from_file_location("legacy_freeway_cms_diff", Path(path).expanduser())
    mod = importlib.util.module_from_spec(spec)
    sys.modules["legacy_freeway_cms_diff"] = mod
    spec.loader.exec_module(mod)
    return mod


HYPOTHESIS_EXAMPLES = 1000

PREFIX = st.sampled_from(["", "國1", "國2", "國3", "國5", "國3甲", "國6", "台62", "汐五高架", "五楊高架", "國1高架",
                          "國1平面", "前方"])
DIRECTION = st.sampled_from(["", "北向", "南向", "東向", "西向", "北上", "南下", "雙向"])
NUM = st.one_of(st.integers(0, 380).map(str), st.tuples(st.integers(0, 380), st.integers(0, 9)).map(
    lambda t: f"{t[0]}.{t[1]}"))
MILEAGE = st.one_of(
    st.just(""),
    NUM.map(lambda n: f"{n}K"),
    st.tuples(NUM, st.sampled_from(["-", "至", "~"]), NUM).map(lambda t: f"{t[0]}{t[1]}{t[2]}K"),
    st.tuples(NUM, NUM).map(lambda t: f"{t[0]}-{t[1]}"),
    NUM.map(lambda n: f"{n}km"),
)
PLACE_NAMES = ["新竹", "新竹系統", "頭份", "內湖", "圓山", "林口", "三重", "安坑", "中和", "南桃園", "坪林", "頭城",
               "汐止系統", "不存在"]
PLACE = st.one_of(
    st.just(""),
    st.tuples(st.sampled_from(PLACE_NAMES), st.sampled_from(["", "北", "南", "東", "西"]),
              st.sampled_from(["出口", "入口", "出", "入", "交流道出口", "向出口"])).map("".join),
    st.tuples(st.sampled_from(PLACE_NAMES), st.sampled_from(PLACE_NAMES)).map(lambda t: f"{t[0]}至{t[1]}"),
)
KEYWORD = st.sampled_from([
    "", "事故", "火燒車", "車禍", "散落物", "掉落物", "故障車", "壅塞", "多處壅塞", "回堵", "車多", "施工", "封閉",
    "管制", "搶修", "演練", "強風", "側風", "天雨路滑", "濃霧", "豪雨", "注意車距", "減速慢行", "1死2傷", "注意壅塞",
    "行經施工路段", "車速30以下", "佔用外側車道", "8分鐘", "往新竹 8分鐘", "安坑-中和 4分鐘", "至新竹約 8 分",
    "12月10日起", "請勿疲勞駕駛", "(圖)", "霧峰", "注意通風", "風景區", "大霧", "陣風", "颱風",
])
SEP = st.sampled_from(["", " "])
TEXTS = st.tuples(PREFIX, DIRECTION, SEP, MILEAGE, SEP, PLACE, SEP, KEYWORD, SEP, KEYWORD).map("".join)
BOARD_SPEC = st.tuples(st.sampled_from(["1", "2", "3", "5"]), st.sampled_from(["N", "S", "E", "W", None]),
                       st.floats(0, 380, allow_nan=False), st.booleans())
TYPES = st.sampled_from([None, None, None, "0", "1"])


def test_live_legacy_hypothesis():
    legacy = _load_legacy()
    if legacy is None:
        pytest.skip("未設定 LEGACY_FREEWAY_CMS_PATH：hypothesis 即時比對僅在本機有舊檔時執行（SC-005）")
    places = group_places("fixture")
    stats: Counter[str] = Counter()

    @settings(max_examples=HYPOTHESIS_EXAMPLES, deadline=None, database=None,
              suppress_health_check=[HealthCheck.too_slow])
    @given(TEXTS, BOARD_SPEC, TYPES)
    def check(raw, bspec, type_):
        stats["examples"] += 1
        hw, d, km, elev = bspec
        text = norm_text(raw)
        assert text == legacy.norm_text(raw)
        legacy_board = {"id": "h", "road": hw, "elevated": elev, "dir": d, "km": km, "mainline": True,
                        "lat": 0.0, "lon": 0.0, "section": ""}
        old_c, new_c = legacy.classify(text, type_), classify(text, type_)
        if old_c != new_c:
            key = explain_classify(text, type_, old_c, new_c)
            assert key is not None, f"表外 classify 差異：{text!r} type={type_} 舊={old_c} 新={new_c}"
            stats["diff"] += 1
            stats[key] += 1
        old_w = legacy.interpret(text, legacy_board, places)
        b = {"road": hw, "dir": d, "km": km, "elevated": elev}
        new_w = legacy_shape(interpret_with_board_level(text, to_board(b), places))
        if new_w != old_w:
            key = explain_interpret(text, b, old_w, new_w)
            assert key is not None, f"表外 interpret 差異：{text!r} 舊={old_w} 新={new_w}"
            stats["diff"] += 1
            stats[key] += 1

    check()
    print(f"\nSC-005 hypothesis 即時比對：日期 {date.today().isoformat()}，範例數 {stats['examples']}，"
          f"差異 {stats['diff']} 條（全數落在 KNOWN_DEVIATIONS："
          + "、".join(f"{k}={v}" for k, v in sorted(stats.items()) if k.startswith(("classify.", "interpret.")))
          + "），表外差異 0")
