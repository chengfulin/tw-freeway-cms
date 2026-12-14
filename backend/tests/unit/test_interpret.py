"""T012：interpret（FR-006；spec 偏離 D-5 c／d／e）。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.interpret import interpret, match_places
from app.domain.models import Board

HW = Path(__file__).resolve().parents[3] / "fixtures" / "prototype-v3" / "hw.json"
PLACES: dict[str, dict[str, float]] = {
    k: {name: float(km) for name, km in v["ic"]}
    for k, v in json.loads(HW.read_text(encoding="utf-8"))["data"].items()
}


def board(highway: str = "1", direction: str | None = "N", km: float = 100.0, elevated: bool = False) -> Board:
    return Board(id=f"b-{highway}-{direction}-{km}", highway=highway, elevated=elevated, direction=direction,
                 km=km, mainline=True, lat=0.0, lon=0.0)


def where(text: str, b: Board):
    return interpret(text, b, PLACES)


# ---------- 里程 ----------

def test_single_point():
    w = where("國1北向96K事故 佔用內側車道", board("1", "N", 98.6))
    assert (w.highway, w.direction, w.km_from, w.km_to, w.level) == ("1", "N", 96.0, 96.0, None)
    assert not w.place_only and not w.other_highway


def test_range_keeps_text_order():
    w = where("國1北向106-100K壅塞 車速30以下", board("1", "N", 108.5))
    assert (w.direction, w.km_from, w.km_to) == ("N", 106.0, 100.0)


def test_range_without_direction_infers_from_order():
    w = where("15-24K 多處壅塞", board("1", "S", 10.0))
    assert (w.highway, w.direction, w.km_from, w.km_to) == ("1", "S", 15.0, 24.0)


def test_explicit_direction_wins_over_range_order():
    w = where("國1北向24-27K壅塞", board("1", "N", 30.0))
    assert (w.direction, w.km_from, w.km_to) == ("N", 24.0, 27.0)


def test_range_with_zhi_and_without_k_before_congestion():
    w = where("國1南向 15至24K 車多", board("1", "S", 10.0))
    assert (w.km_from, w.km_to) == (15.0, 24.0)
    w = where("國1南向 15~18 壅塞", board("1", "S", 10.0))
    assert (w.km_from, w.km_to) == (15.0, 18.0)


def test_km_unit_is_not_mileage():
    assert where("前方 3km 壅塞", board("1", "S", 10.0)).km_from is None


def test_point_without_prefix_uses_board_highway_and_direction():
    w = where("前方32K事故 請減速", board("3", "S", 31.0))
    assert (w.highway, w.direction, w.km_from) == ("3", "S", 32.0)


# ---------- 方向字 ----------

@pytest.mark.parametrize(
    ("text", "expected"),
    [("北上 25K 管制", "N"), ("國1南向25K 施工", "S"), ("國2東向11K 故障車 佔用路肩", "E")],
)
def test_direction_words(text, expected):
    b = board("2", "E", 9.0) if "國2" in text else board("1", "N", 30.0)
    assert where(text, b).direction == expected


def test_both_directions():
    w = where("雙向 20K 施工 封閉", board("1", "N", 30.0))
    assert (w.direction, w.km_from) == (None, 20.0)


# ---------- 層別（平面／高架）----------

def test_level_elevated_from_text():
    assert where("國1高架南向30K 事故", board("1", "S", 26.0)).level == "elevated"


def test_level_surface_from_text():
    assert where("國1平面南向25K 施工", board("1", "S", 26.0)).level == "surface"


def test_level_from_elevated_board_without_prefix():
    assert where("前方30.5K事故", board("1", "S", 26.0, elevated=True)).level == "elevated"


def test_named_elevated_section_on_elevated_board():
    w = where("汐五高架南向30.5K事故 佔用外側車道", board("1", "S", 28.0, elevated=True))
    assert (w.highway, w.level, w.direction, w.km_from) == ("1", "elevated", "S", 30.5)


def test_level_only_for_highway_1():
    assert where("國3高架南向30K 事故", board("3", "S", 26.0)).level is None


# ---------- D-5 c：天候也判讀位置 ----------

def test_weather_with_mileage_is_located():
    w = where("國1南向39-41K 強風", board("1", "S", 37.5))
    assert (w.highway, w.direction, w.km_from, w.km_to) == ("1", "S", 39.0, 41.0)
    assert not w.place_only and not w.other_highway


def test_weather_without_mileage():
    w = where("天雨路滑 減速慢行", board("1", "N", 105.0))
    assert w.km_from is None and w.km_to is None


# ---------- D-5 d：只命中單一出入口 ----------

@pytest.mark.parametrize(
    ("text", "place", "km"),
    [("新竹出口車多", "新竹", 95.6), ("新竹出口車多 請提早變換車道", "新竹", 95.6), ("林口出口 車多", "林口", 41.6)],
)
def test_single_exit_is_place_only(text, place, km):
    b = board("1", "S", 40.2) if "林口" in text else board("1", "N", 101.3)
    w = where(text, b)
    assert w.place == place and w.km_from == km == w.km_to
    assert w.place_only is True


def test_between_places_is_not_place_only():
    w = where("內湖至圓山 壅塞", board("1", "S", 20.0))
    assert (w.place, w.km_from, w.km_to, w.direction) == ("內湖至圓山", 17.0, 23.4, "S")
    assert w.place_only is False


def test_direction_hint_next_to_place():
    w = where("三重北入 車多", board("1", "N", 30.0))
    assert (w.place, w.direction, w.place_only) == ("三重", "N", True)


# ---------- 004 CR-01：出入口種類（place_kind）----------

@pytest.mark.parametrize(
    ("text", "kind"),
    [("竹北出口壅塞", "exit"), ("圓山北向出口壅塞", "exit"), ("新竹交流道出口 壅塞", "exit"),
     ("三重出入口壅塞", "both"), ("三重北入口壅塞", "entrance"), ("三重北入 車多", None), ("新竹出 車多", None),
     ("三重入口 圓山出口壅塞", "entrance")],  # 只取第一個命中（已知限制）
)
def test_place_kind(text, kind):
    w = where(text, board("1", "N", 30.0))
    assert w.place_only is True
    assert w.place_kind == kind


def test_place_kind_none_without_single_place():
    assert where("內湖至圓山 壅塞", board("1", "S", 20.0)).place_kind is None
    assert where("23K 圓山出口壅塞", board("1", "N", 30.0)).place_kind is None  # 里程優先
    assert where("天雨路滑", board("1", "N", 30.0)).place_kind is None


def test_match_places_appends_kind_keeping_indexes():
    hit = match_places("圓山北向出口壅塞", PLACES["1"])
    assert hit == ("圓山", 23.4, 23.4, "N", True, "exit")
    assert match_places("內湖至圓山 壅塞", PLACES["1"])[4:] == (False, None)


def test_match_places_prefers_interchange_over_system():
    assert match_places("新竹出口 壅塞", PLACES["1"])[0] == "新竹"
    assert match_places("新竹系統出口 壅塞", PLACES["1"])[0] == "新竹系統"
    assert match_places("沒有地名", PLACES["1"]) is None
    assert match_places("新竹出口", {}) is None


# ---------- D-5 e：內容講別條國道 ----------

def test_other_highway_on_board():
    w = where("國3南向31-34K壅塞 車速20以下", board("1", "N", 103.0))
    assert w.other_highway is True
    assert w.highway == "3"


def test_branch_highway_is_other_highway():
    w = where("國3甲 2K 事故", board("3", "S", 1.0))
    assert w.highway is None and w.other_highway is True


def test_same_highway_prefix_is_not_other():
    assert where("國1北向96K事故", board("1", "N", 98.6)).other_highway is False


def test_non_freeway_road_is_not_other_highway():
    w = where("台62 壅塞", board("1", "N", 50.0))
    assert w.highway is None and w.other_highway is False


def test_direction_mismatch_drops_highway():
    w = where("國1西向5K 事故", board("1", "S", 26.0))
    assert w.highway is None and w.road_label == "其他道路"


# ---------- 性質 ----------

TOKENS = st.sampled_from([
    "國1", "國3", "國5", "國2", "國3甲", "台62", "北向", "南向", "東向", "西向", "雙向", "北上", "高架", "平面",
    "96K", "39-41K", "15至24K", "106-100K", "3km", "新竹出口", "內湖至圓山", "三重北入", "三重出入口",
    "圓山北向出口", "事故", "壅塞", "車多", "施工", "強風", "天雨路滑", " ", "前方", "車速30以下",
])
BOARDS = st.builds(board, st.sampled_from(["1", "2", "3", "5"]), st.sampled_from(["N", "S", "E", "W", None]),
                   st.floats(0, 400), st.booleans())


@given(st.lists(TOKENS, max_size=6).map("".join), BOARDS)
def test_interpret_properties(text, b):
    w = where(text, b)
    if w.place_only:
        assert w.place is not None and w.km_from == w.km_to is not None
        assert "至" not in w.place
    # 004 CR-01：出入口種類只在命中單一出入口時有值
    assert w.place_kind in (None, "exit", "entrance", "both")
    if w.place_kind is not None:
        assert w.place_only
        # 種類須與文字相符
        assert {"exit": "出口", "entrance": "入口", "both": "出入口"}[w.place_kind] in text
    if w.other_highway:
        assert w.highway != b.highway
    if w.level is not None:
        assert w.level in ("surface", "elevated")
    if w.km_from is None:
        assert w.km_to is None


# ---------- 004 CR-03：別名表定位（R-05、R-06）----------

ALIAS_TEXT = "濱江街往建國高架封閉施工"


def test_cr03_alias_locates_interchange_point():
    """CR-03-1：別名命中 → 圓山單點、place_alias、非 place_only；層別取表值平面（不因「建國高架」判高架）。"""
    w = where(ALIAS_TEXT, board("1", "S", 22.55))
    assert (w.highway, w.direction, w.level) == ("1", "S", "surface")
    assert w.km_from == w.km_to == PLACES["1"]["圓山"]
    assert (w.place, w.place_alias, w.place_only, w.place_kind, w.other_highway) == ("圓山", True, False, None, False)


def test_cr03_alias_direction_word_and_northbound_board():
    """Edge Case：北向看板沿用看板方向；原文方向字優先（基準規則）。"""
    assert where(ALIAS_TEXT, board("1", "N", 25.0)).direction == "N"
    assert where("南向 " + ALIAS_TEXT, board("1", "N", 25.0)).direction == "S"


def test_cr03_6_alias_level_overrides_elevated_board():
    """CR-03-6：高架看板（無國道前綴，基準判高架）→ 層別仍取別名表的平面。"""
    w = where(ALIAS_TEXT, board("1", "S", 22.0, elevated=True))
    assert (w.level, w.place_alias, w.km_from) == ("surface", True, PLACES["1"]["圓山"])


def test_cr03_alias_level_none_rejudges_text_without_alias(monkeypatch):
    """R-05：別名表層別為空 → 以去除別名字串的原文依基準判讀（「建國高架」不算寫了高架）。"""
    from app.domain import place_aliases
    monkeypatch.setitem(place_aliases.PLACE_ALIASES, "1", {"濱江街": ("圓山", None), "建國高架": ("圓山", None)})
    w = where(ALIAS_TEXT, board("1", "S", 22.0))
    assert (w.place_alias, w.level) == (True, None)  # 交由 D-5 j 平面推定（make_message）
    assert where("高架 " + ALIAS_TEXT, board("1", "S", 22.0)).level == "elevated"
    assert where(ALIAS_TEXT, board("1", "S", 22.0, elevated=True)).level == "elevated"  # 高架看板（基準）


@pytest.mark.parametrize("text", [
    "23K " + ALIAS_TEXT,  # 里程優先
    "內湖至圓山 " + ALIAS_TEXT,  # 「甲至乙」優先
    "濱江街往圓山出口封閉",  # 命中交流道地名（CR-03-5）
])
def test_cr03_5_baseline_hits_take_precedence(text):
    w = where(text, board("1", "S", 22.0))
    assert not w.place_alias and w.km_from is not None


def test_cr03_5_place_hit_keeps_place_only():
    w = where("濱江街往圓山出口封閉", board("1", "S", 22.0))
    assert (w.place, w.place_only, w.place_alias) == ("圓山", True, False)


def test_cr03_7_alias_target_missing_from_table_is_miss():
    places = {"1": {k: v for k, v in PLACES["1"].items() if k != "圓山"}}
    w = interpret(ALIAS_TEXT, board("1", "S", 22.0), places)
    assert (w.place_alias, w.km_from, w.km_to, w.place) == (False, None, None, None)
    assert w.level == "elevated"  # 未命中時層別維持基準判讀（原文含「高架」）


@pytest.mark.parametrize(("text", "b"), [
    (ALIAS_TEXT, board("3", "S", 22.0)),  # 國 3 看板
    ("台62 往建國高架封閉施工", board("1", "S", 22.0)),  # 省道
    ("國3 " + ALIAS_TEXT, board("1", "S", 22.0)),  # 別條國道
])
def test_cr03_10_alias_only_for_its_highway(text, b):
    w = where(text, b)
    assert not w.place_alias and w.km_from is None


def test_cr03_alias_lookup_returns_none_when_target_missing():
    from app.domain.place_aliases import find_alias
    assert find_alias(ALIAS_TEXT, "1", {"圓山": 23.4}) == ("圓山", "surface")
    assert find_alias(ALIAS_TEXT, "1", {}) is None
    assert find_alias(ALIAS_TEXT, "3", {"圓山": 23.4}) is None
    assert find_alias("圓山出口", "1", {"圓山": 23.4}) is None
