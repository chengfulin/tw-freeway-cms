"""008 domain/query.py 的單元測試（FR-002～FR-006、FR-008、FR-009；data-model §2～§4）。

ISP 分割表（§TR-7）；每個 story 新增的案例補進此表。

| 特徵 | blocks | base |
|---|---|---|
| C1 範圍寫法 | a 起迄皆純數字｜b 名稱｜c at＋radiusKm｜d K、公里加公尺｜e 格式錯誤（US3）｜f 名稱與里程混用 | a |
| C2 起迄順序 | a from < to｜b from > to｜c from = to | a |
| C3 direction | a 省略｜b both｜c 遞增方向（S／E）｜d 遞減方向（N／W）｜e 不屬該國道（US3） | a |
| C4 國道 | a 南北向（1、3、5）｜b 東西向（2）｜c 省略且可推定｜d 非 1、2、3、5（US3）｜e 省略且無法推定（US3） | a |
| C5 範圍與國道端點 | a 在國道範圍內｜b 部分超出（截斷）｜c 完全在外（US3） | a |
| C6 小數位數 | a 3 位以內｜b 超過 3 位（取到 3 位） | a |
| C7 名稱比對 | a 完全相同｜b 去尾交流道、端（留系統）｜c 包含且唯一｜d 臺→台｜e 多個（US3）｜f 沒有（US3） | a |
| C8 radiusKm | a 省略（3）｜b 指定 | a |

US1 案例：base、C2b（US1-3）、C2c、C3b、C3c、C3d（US1-4 含 C3a）、C4b、C6b。
US2 案例：C1b＋C4c＋C2a／C2b（US2-1、US2-2）、C1b＋C3b（US2-3）、C1f（US2-4）、C1c＋C8b（US2-5）、C8a、C7a～d
（US2-6）、C5b（US2-7）、C1d（US2-8）、C1b＋C3c／C3d、C1b＋C2c、C1b＋C4b。
尚未支援的 block（C1e、C3e、C4d～e、C5c、C7e～f 與參數組合錯誤）以 test_us1_minimal_unsupported_inputs_raise、
test_us2_unresolved_names_raise 確認不會悄悄回 200；US3 實作錯誤碼時以各自的案例取代。
"""

from __future__ import annotations

import pytest

from app.domain.query import ConditionsArgs, ResolvedQuery, match_place, parse_km, resolve_conditions
from tests.agent_places import AGENT_PLACES


def resolve(**kw: str) -> ResolvedQuery:
    return resolve_conditions(ConditionsArgs(**kw), AGENT_PLACES)


def test_008_fr002_base_plain_km_range() -> None:
    """base：國 1、10 到 40、未指定方向 → [10, 40]、雙向（N 在前）。"""
    q = resolve(highway="1", from_="10", to="40")
    assert q == ResolvedQuery(highway="1", directions=("N", "S"), lo=10.0, hi=40.0)


@pytest.mark.parametrize(("a", "b"), [("107", "108"), ("108", "107")])
def test_us1_3_swapped_ends_same_result(a: str, b: str) -> None:
    """US1-3：起迄寫成 107 到 108 或 108 到 107 → 結果相同，km 為 [107, 108]。"""
    q = resolve(highway="1", from_=a, to=b, direction="N")
    assert (q.lo, q.hi) == (107.0, 108.0)
    assert q.directions == ("N",)


@pytest.mark.parametrize(("highway", "expected"), [("1", ("N", "S")), ("3", ("N", "S")), ("5", ("N", "S")),
                                                   ("2", ("W", "E"))])
def test_us1_4_no_direction_returns_both_decreasing_first(highway: str, expected: tuple[str, str]) -> None:
    """US1-4：只給里程、沒給方向 → 兩個方向，遞減方向（N 或 W）在前（FR-008）。"""
    assert resolve(highway=highway, from_="0", to="10").directions == expected


@pytest.mark.parametrize(("highway", "direction"), [("1", "S"), ("1", "N"), ("2", "E"), ("2", "W")])
def test_008_fr006_single_direction(highway: str, direction: str) -> None:
    assert resolve(highway=highway, from_="0", to="10", direction=direction).directions == (direction,)


@pytest.mark.parametrize(("highway", "expected"), [("1", ("N", "S")), ("2", ("W", "E"))])
def test_008_fr006_direction_both(highway: str, expected: tuple[str, str]) -> None:
    assert resolve(highway=highway, from_="0", to="10", direction="both").directions == expected


def test_008_fr006_same_ends_query_point_both_directions() -> None:
    """Edge Cases：起迄相同 → 查該點，雙向。"""
    q = resolve(highway="3", from_="33", to="33")
    assert (q.lo, q.hi, q.directions) == (33.0, 33.0, ("N", "S"))


def test_008_fr008_rounded_to_3_decimals() -> None:
    q = resolve(highway="1", from_="10.12345", to="20.98765")
    assert (q.lo, q.hi) == (10.123, 20.988)


def test_008_fr009_range_touching_highway_ends_accepted() -> None:
    """國 5 為 0–54.3：恰到端點不算超出。"""
    q = resolve(highway="5", from_="0", to="54.3")
    assert (q.lo, q.hi) == (0.0, 54.3)


@pytest.mark.parametrize("kw", [
    {"highway": "1", "from_": "-5", "to": "10"},  # C1e 格式錯誤（US3）
    {"highway": "1", "from_": "33-35", "to": "40"},
    {"highway": "3", "from_": "33 K+500", "to": "35"},
    {"highway": "3", "from_": "33K 500", "to": "35"},  # 未編碼的 + 在網址中成為空白
    {"highway": "1", "from_": "１０", "to": "20"},  # 全形數字不是里程，當名稱查無
    {"highway": "2", "from_": "0", "to": "10", "direction": "N"},  # C3e 不屬該國道（US3）
    {"from_": "10", "to": "20"},  # C4c 只給里程卻省略國道（US3）
    {"highway": "4", "from_": "10", "to": "20"},  # C4d（US3）
    {"highway": "5", "from_": "60", "to": "70"},  # C5c 完全在外（US3）
    {"highway": "5", "at": "60"},  # 中心點在外（US3）
    {"highway": "1", "from_": "10"},  # 缺一端（US3）
    {"highway": "1", "to": "10"},
    {"highway": "1"},  # 三者皆無（US3）
    {"highway": "1", "at": "10", "from_": "5"},  # at 與 from 併用（US3）
    {"highway": "1", "from_": "5", "to": "10", "radius_km": "3"},  # radiusKm 只能與 at 併用（US3）
    {"highway": "1", "at": "10", "radius_km": "0"},  # radiusKm 須為有限正數（US3）
    {"highway": "1", "at": "10", "radius_km": "abc"},
    {"highway": "1", "at": "10", "radius_km": "inf"},
    {"highway": "1", "at": "10", "radius_km": "３"},
])
def test_us1_minimal_unsupported_inputs_raise(kw: dict[str, str]) -> None:
    """尚未支援的輸入一律拋出（路由回 500），不悄悄回錯誤的 200。US3 以 QueryError 的案例取代。"""
    with pytest.raises(NotImplementedError):
        resolve(**kw)


# ---------- US2：以交流道名稱查詢 ----------

@pytest.mark.parametrize("value", ["33.5", "33.5K", "33.5k", "33.5 k", "33.5  K", "33K+500"])
def test_us2_8_parse_km_notations_equal(value: str) -> None:
    """US2-8：33.5、33.5K、33.5 k、33K+500 都是 33.5（FR-003；K 大小寫皆可、前面可有空白）。"""
    assert parse_km(value) == 33.5


@pytest.mark.parametrize(("value", "expected"), [("33", 33.0), ("0", 0.0), ("33K", 33.0), ("33K+0", 33.0),
                                                 ("33K+050", 33.05), ("0k+5", 0.005)])
def test_008_fr003_parse_km_values(value: str, expected: float) -> None:
    assert parse_km(value) == expected


@pytest.mark.parametrize("value", ["-5", "+5", "33-35", "33.", ".5", "33.5.1", "33K+", "33K+1500", "33K+5.5",
                                   "33.5K+500", "33 K+500", "33K 500", "33KK", "K33", "１０", "33Ｋ", "汐止",
                                   "33 公里"])
def test_008_fr003_parse_km_rejects(value: str) -> None:
    """不合里程格式者不是里程（數字只認半形）；以數字或正負號開頭者由 resolve_conditions 拒絕。"""
    assert parse_km(value) is None


@pytest.mark.parametrize(("highway", "text", "expected"), [
    ("1", "台中", ("台中", ["台中"])),  # C7a
    ("1", "臺中", ("台中", ["台中"])),  # C7d
    ("1", "台中交流道", ("台中", ["台中"])),  # C7b
    ("1", "臺中交流道", ("台中", ["台中"])),
    ("5", "蘇澳端", ("蘇澳", ["蘇澳"])),  # C7b 去尾「端」
    ("1", "新竹系統交流道", ("新竹系統", ["新竹系統"])),  # C7b 保留「系統」
    ("1", "汐止", ("汐止", ["汐止"])),  # C7a 完全相同優先於包含（汐止系統）
    ("1", "基隆", ("基隆端", ["基隆端"])),  # C7c 包含且唯一
    ("5", "坪林", ("坪林交控", ["坪林交控"])),
    ("1", "中壢轉接", (None, ["中壢轉接一", "中壢轉接二"])),  # C7e
    ("1", "大溪", (None, [])),  # C7f
    ("1", "交流道", (None, [])),
])
def test_us2_6_match_place(highway: str, text: str, expected: tuple[str | None, list[str]]) -> None:
    """FR-004 名稱比對：完全相同 → 去尾「交流道」「端」後相同 → 包含且唯一；「臺」視同「台」（US2-6）。"""
    assert match_place(AGENT_PLACES[highway], text) == expected


@pytest.mark.parametrize("text", ["台中", "臺中", "台中交流道"])
@pytest.mark.parametrize("highway", ["1", None])
def test_us2_6_name_spellings_same_result(text: str, highway: str | None) -> None:
    kw = {"highway": highway} if highway else {}
    assert resolve(**kw, at=text) == resolve(highway="1", at="台中")


def test_us2_1_names_infer_highway_and_direction() -> None:
    """US2-1：汐止到林口、不指定國道 → 國 1（汐止在國 3 也有候選「汐止系統」，林口只在國 1）、南向、[10.5, 41.5]。"""
    assert resolve(from_="汐止", to="林口") == ResolvedQuery(highway="1", directions=("S",), lo=10.5, hi=41.5)


def test_us2_2_swapped_names_reverse_direction() -> None:
    assert resolve(from_="林口", to="汐止") == ResolvedQuery(highway="1", directions=("N",), lo=10.5, hi=41.5)


def test_us2_3_names_with_both_directions() -> None:
    assert resolve(from_="汐止", to="林口", direction="both").directions == ("N", "S")


@pytest.mark.parametrize("direction", ["N", "S"])
def test_008_fr006_names_with_explicit_direction(direction: str) -> None:
    """指定方向時照指定，不依名稱順序推定。"""
    assert resolve(from_="汐止", to="林口", direction=direction).directions == (direction,)


def test_008_fr006_same_name_both_ends_both_directions() -> None:
    assert resolve(from_="林口", to="林口") == ResolvedQuery(highway="1", directions=("N", "S"), lo=41.5, hi=41.5)


def test_008_fr006_names_on_east_west_highway() -> None:
    assert resolve(from_="桃園機場", to="鶯歌系統").directions == ("E",)
    assert resolve(from_="鶯歌系統", to="桃園機場").directions == ("W",)


@pytest.mark.parametrize("kw", [{"from_": "林口", "to": "50"}, {"from_": "50", "to": "林口"},
                                {"highway": "1", "from_": "林口", "to": "50"}, {"from_": "林口", "to": "50K"}])
def test_us2_4_name_and_km_mixed_both_directions(kw: dict[str, str]) -> None:
    """US2-4：一端林口（只有國 1）、一端里程 50，不論有沒有指定國 1 → 國 1、雙向（不推定方向）。"""
    assert resolve(**kw) == ResolvedQuery(highway="1", directions=("N", "S"), lo=41.5, hi=50.0)


def test_us2_5_at_with_radius() -> None:
    """US2-5：國 1 台中（178.6K）、半徑 5 → [173.6, 183.6]、雙向。"""
    assert resolve(highway="1", at="台中", radius_km="5") == ResolvedQuery(highway="1", directions=("N", "S"),
                                                                          lo=173.6, hi=183.6)


def test_008_fr002_at_default_radius_3() -> None:
    q = resolve(highway="3", at="33.5K")
    assert (q.lo, q.hi, q.directions) == (30.5, 36.5, ("N", "S"))


def test_008_fr002_at_radius_decimal_and_direction() -> None:
    q = resolve(at="林口", radius_km="0.5", direction="S")
    assert q == ResolvedQuery(highway="1", directions=("S",), lo=41.0, hi=42.0)


@pytest.mark.parametrize(("kw", "expected"), [
    ({"highway": "5", "from_": "50", "to": "60", "direction": "S"}, (50.0, 54.3)),  # US2-7
    ({"highway": "5", "from_": "60", "to": "50"}, (50.0, 54.3)),
    ({"highway": "5", "from_": "宜蘭", "to": "100"}, (38.6, 54.3)),
    ({"highway": "5", "at": "蘇澳"}, (51.3, 54.3)),
    ({"at": "南港系統", "radius_km": "5"}, (0.0, 5.0)),  # 南港系統只在國 5（國 1、國 3 的表無此名）
    ({"highway": "5", "at": "54.3", "radius_km": "100"}, (0.0, 54.3)),
])
def test_us2_7_range_clipped_to_highway_ends(kw: dict[str, str], expected: tuple[float, float]) -> None:
    """US2-7：範圍有一端超出國道端點時截到端點（國 5 為 0–54.3，highway_range；DEC-5）。"""
    q = resolve(**kw)
    assert (q.lo, q.hi) == expected


@pytest.mark.parametrize("value", ["33.5", "33.5K", "33.5 k", "33K+500"])
def test_us2_8_km_notations_same_query(value: str) -> None:
    assert resolve(highway="3", from_=value, to="35") == resolve(highway="3", from_="33.5", to="35")


@pytest.mark.parametrize("kw", [
    {"highway": "1", "at": "中壢轉接"},  # C7e 歧義（US3 PLACE_AMBIGUOUS）
    {"highway": "1", "from_": "大溪", "to": "林口"},  # C7f 該國道沒有（US3 PLACE_NOT_FOUND）
    {"from_": "坪林", "to": "林口"},  # C4e 沒有國道同時具備（US3 PLACE_NOT_FOUND）
    {"at": "新竹系統"},  # C4e 多條國道具備（US3 HIGHWAY_REQUIRED）
    {"at": "不存在的地點"},
    {"from_": "汐止系統", "to": "50"},  # 汐止系統在國 1、國 3 都有
])
def test_us2_unresolved_names_raise(kw: dict[str, str]) -> None:
    """名稱無法唯一換算時一律拋出，不悄悄回 200；錯誤碼與 details 由 US3 補上。"""
    with pytest.raises(NotImplementedError):
        resolve(**kw)
