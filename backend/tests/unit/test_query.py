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
US3 案例（錯誤，data-model §3.1 步驟 2～6）：參數組合 2a～2d、C1e（2e）、radiusKm 2f、C4d（3a）、C4e 與只給里程
（3b～3d）、C3e（4a）、C7e～f（5a、5b）、C5c（6a、6b），以及多個錯誤並存時只回第一個（檢查順序）。

resolve_places_query（data-model §3.2；FR-019）另有一表：

| 特徵 | blocks | base |
|---|---|---|
| P1 條件 | a name｜b km｜c 都給（2a）｜d 都沒給（2a） | a |
| P2 km 寫法 | a 數字、K、公里加公尺｜b 格式錯誤，含以文字開頭（2b） | a |
| P3 highway | a 省略｜b 1、2、3、5｜c 其他值（3a）｜d 給 km 卻省略（3b） | a |
| P4 km 與國道範圍 | a 範圍內（含端點）｜b 範圍外（4a） | a |

US5 案例：base（P1a＋P3a）、P1a＋P3b（US5-6）、P1b＋P2a＋P3b＋P4a（US5-3）、P3d（US5-5）、P1c、P1d（US5-5）、
P2b、P3c、P4b（US5-7），以及多個錯誤並存時只回第一個。
"""

from __future__ import annotations

import pytest

from app.domain.query import (
    ByKm,
    ByName,
    ConditionsArgs,
    PlacesArgs,
    QueryError,
    ResolvedQuery,
    match_place,
    parse_km,
    resolve_conditions,
    resolve_places_query,
)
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


# ---------- US3：參數有誤時能自行修正 ----------

def error_of(**kw: str) -> QueryError:
    with pytest.raises(QueryError) as exc:
        resolve(**kw)
    return exc.value


def assert_error(kw: dict[str, str], code: str, details: dict, *keywords: str) -> QueryError:
    """code、details 完全相同，message 為非空中文且含各關鍵字。"""
    e = error_of(**kw)
    assert (e.code, e.details) == (code, details), (e.code, e.details, e.message)
    assert e.message and all(k in e.message for k in keywords), e.message
    return e


@pytest.mark.parametrize(("kw", "fields", "keywords"), [
    ({"highway": "1", "at": "10", "from_": "5"}, ["at", "from"], ("from", "at")),  # 2a
    ({"highway": "1", "at": "10", "to": "5"}, ["at", "to"], ("to", "at")),
    ({"highway": "1", "at": "10", "from_": "5", "to": "8"}, ["at", "from", "to"], ("from", "to", "at")),
    ({"highway": "1"}, ["from", "to", "at"], ("from", "to", "at")),  # 2b
    ({"highway": "1", "radius_km": "3"}, ["from", "to", "at"], ("from", "to", "at")),
    ({"highway": "1", "from_": "5", "to": "10", "radius_km": "3"}, ["radiusKm"], ("radiusKm", "at")),  # 2c
    ({"highway": "1", "from_": "5", "radius_km": "3"}, ["radiusKm"], ("radiusKm", "at")),  # 只有 from 也先報 2c
    ({"highway": "1", "from_": "10"}, ["to"], ("to", "at")),  # 2d
    ({"highway": "1", "to": "10"}, ["from"], ("from", "at")),
])
def test_us3_10_combination_errors(kw: dict[str, str], fields: list[str], keywords: tuple[str, ...]) -> None:
    """US3-10（2a～2d）：fields 列出缺少或衝突的參數，message 指出要補上或擇一的參數。"""
    assert_error(kw, "INVALID_ARGUMENT", {"fields": fields}, *keywords)


@pytest.mark.parametrize(("kw", "field"), [
    ({"highway": "1", "from_": "-5", "to": "10"}, "from"),  # US3-11
    ({"highway": "1", "from_": "33-35", "to": "40"}, "from"),
    ({"highway": "1", "from_": "+5", "to": "40"}, "from"),
    ({"highway": "3", "from_": "33K+1500", "to": "35"}, "from"),  # 公尺超過 999
    ({"highway": "3", "from_": "33 K+500", "to": "35"}, "from"),
    ({"highway": "3", "from_": "33", "to": "35.5.1"}, "to"),
    ({"highway": "3", "at": "33KK"}, "at"),
    ({"highway": "3", "from_": "33-35", "to": "-1"}, "from"),  # 依 from、to、at 順序只報第一個
])
def test_us3_11_km_notation_errors(kw: dict[str, str], field: str) -> None:
    """2e：以數字或正負號開頭卻不合里程格式 → fields 為該參數，message 附正確寫法與 + 的編碼提示。"""
    e = assert_error(kw, "INVALID_ARGUMENT", {"fields": [field]}, field, "33.5K", "%2B")
    assert "+ 須編碼" in e.message


def test_us3_r16_unencoded_plus_hint() -> None:
    """research R-16：網址中未編碼的 33K+500 在服務端是 33K 500 → 2e，message 提示寫成 %2B。"""
    e = assert_error({"highway": "3", "from_": "33K 500", "to": "35"}, "INVALID_ARGUMENT", {"fields": ["from"]})
    assert "%2B" in e.message and "+ 須編碼" in e.message


@pytest.mark.parametrize("value", ["0", "abc", "-1", "inf", "nan", "1e999", "３"])
def test_us3_11_invalid_radius(value: str) -> None:
    """2f：radiusKm 須為有限正數。"""
    assert_error({"highway": "1", "at": "10", "radius_km": value}, "INVALID_ARGUMENT", {"fields": ["radiusKm"]},
                 "radiusKm")


@pytest.mark.parametrize("highway", ["4", "0", "N1", "１"])
def test_us3_11_invalid_highway(highway: str) -> None:
    """3a：highway 不是 1、2、3、5 → allowed 列出可用值。"""
    assert_error({"highway": highway, "from_": "10", "to": "20"}, "INVALID_ARGUMENT",
                 {"fields": ["highway"], "allowed": ["1", "2", "3", "5"]}, "1、2、3、5")


@pytest.mark.parametrize("kw", [{"from_": "10", "to": "20"}, {"at": "33"}, {"at": "33", "radius_km": "5"}])
def test_us3_2_km_only_requires_highway(kw: dict[str, str]) -> None:
    """US3-2（3b）：只給里程、沒給國道 → HIGHWAY_REQUIRED，candidates 為空物件，message 含「國道」。"""
    assert_error(kw, "HIGHWAY_REQUIRED", {"candidates": {}}, "國道", "highway")


def test_us3_8_names_on_different_highways() -> None:
    """US3-8（3c）：坪林（國 5 的坪林交控）到林口（國 1）、不指定國道 → PLACE_NOT_FOUND，places 列出各自所在國道。"""
    assert_error({"from_": "坪林", "to": "林口"}, "PLACE_NOT_FOUND",
                 {"places": [{"name": "坪林", "foundOn": {"5": ["坪林交控"]}},
                             {"name": "林口", "foundOn": {"1": ["林口"]}}]},
                 "坪林", "林口")


@pytest.mark.parametrize(("kw", "places"), [
    ({"at": "不存在的地點"}, [{"name": "不存在的地點", "foundOn": {}}]),
    ({"at": "１０"}, [{"name": "１０", "foundOn": {}}]),  # 全形數字是名稱
    ({"from_": "林口", "to": "林口外"}, [{"name": "林口", "foundOn": {"1": ["林口"]}},
                                       {"name": "林口外", "foundOn": {}}]),
    ({"from_": "不存在", "to": "不存在"}, [{"name": "不存在", "foundOn": {}}]),  # 同名只列一次
])
def test_us3_fr005_no_highway_has_all_names(kw: dict[str, str], places: list[dict]) -> None:
    """3c：沒有國道具備全部名稱；查無者 foundOn 為空物件。"""
    e = assert_error(kw, "PLACE_NOT_FOUND", {"places": places})
    assert all(p["name"] in e.message for p in places)


@pytest.mark.parametrize(("kw", "candidates", "keywords"), [
    ({"at": "新竹系統"}, {"1": ["新竹系統"], "3": ["新竹系統"]}, ("新竹系統", "國道")),  # US3-1
    ({"from_": "汐止系統", "to": "50"}, {"1": ["汐止系統"], "3": ["汐止系統"]}, ("汐止系統",)),
    ({"from_": "汐止系統", "to": "新竹系統"}, {"1": ["新竹系統", "汐止系統"], "3": ["新竹系統", "汐止系統"]},
     ("汐止系統", "新竹系統")),
])
def test_us3_1_names_on_several_highways(kw: dict[str, str], candidates: dict, keywords: tuple[str, ...]) -> None:
    """US3-1（3d）：多條國道具備全部名稱 → HIGHWAY_REQUIRED，candidates 為各國道候選的聯集（排序）。"""
    assert_error(kw, "HIGHWAY_REQUIRED", {"candidates": candidates}, *keywords)


@pytest.mark.parametrize(("highway", "direction", "allowed"), [
    ("2", "N", ["W", "E"]),  # US3-6
    ("2", "S", ["W", "E"]),
    ("1", "E", ["N", "S"]),
    ("5", "W", ["N", "S"]),
    ("1", "X", ["N", "S"]),
    ("1", "Both", ["N", "S"]),
])
def test_us3_6_direction_not_on_highway(highway: str, direction: str, allowed: list[str]) -> None:
    """US3-6（4a）：方向不屬該國道或不在列舉內 → allowed 為該國道的兩個方向（遞減在前）。"""
    assert_error({"highway": highway, "from_": "0", "to": "10", "direction": direction}, "INVALID_ARGUMENT",
                 {"fields": ["direction"], "allowed": allowed}, *allowed)


def test_us3_3_ambiguous_name() -> None:
    """US3-3（5a）：國 1「中壢轉接」→ PLACE_AMBIGUOUS，candidates 為兩個名稱。"""
    assert_error({"highway": "1", "at": "中壢轉接"}, "PLACE_AMBIGUOUS",
                 {"name": "中壢轉接", "candidates": ["中壢轉接一", "中壢轉接二"]}, "中壢轉接一", "中壢轉接二")


def test_us3_fr005_ambiguous_name_after_highway_inferred() -> None:
    """省略國道：中壢轉接只有國 1 有候選 → 推定國 1 後仍歧義。"""
    assert error_of(at="中壢轉接").code == "PLACE_AMBIGUOUS"


@pytest.mark.parametrize(("kw", "places"), [
    ({"highway": "1", "at": "大溪"}, [{"name": "大溪", "foundOn": {"3": ["大溪"]}}]),  # US3-4
    ({"highway": "1", "from_": "不存在", "to": "大溪"}, [{"name": "不存在", "foundOn": {}}]),
    ({"highway": "1", "from_": "大溪", "to": "不存在"}, [{"name": "不存在", "foundOn": {}}]),  # 先報各國道都查不到的
    ({"highway": "5", "at": "汐止"}, [{"name": "汐止", "foundOn": {"1": ["汐止"], "3": ["汐止系統"]}}]),
    ({"highway": "1", "at": "１０"}, [{"name": "１０", "foundOn": {}}]),
])
def test_us3_4_name_not_on_highway(kw: dict[str, str], places: list[dict]) -> None:
    """US3-4（5b）：該國道沒有 → PLACE_NOT_FOUND，foundOn 指出其他國道的候選（都沒有時為空物件）。"""
    e = assert_error(kw, "PLACE_NOT_FOUND", {"places": places}, places[0]["name"], f"國道 {kw['highway']} 號")
    for hw in places[0]["foundOn"]:
        assert f"國道 {hw} 號" in e.message


@pytest.mark.parametrize("highway", [None, "1", "2", "3"])
def test_us3_8_no_common_highway_lists_both(highway: str | None) -> None:
    """US3-8：起迄名稱沒有共同的國道時，不論是否指定國道都一次列出兩者所在的國道。"""
    assert_error({"highway": highway, "from_": "林口", "to": "大溪"}, "PLACE_NOT_FOUND",
                 {"places": [{"name": "林口", "foundOn": {"1": ["林口"]}},
                             {"name": "大溪", "foundOn": {"3": ["大溪"]}}]},
                 "林口", "大溪")


def test_us3_4_both_names_on_another_highway() -> None:
    """指定的國道沒有、但另一條國道同時具備起迄名稱 → 指出該國道，改查即可。"""
    e = assert_error({"highway": "1", "from_": "安坑", "to": "大溪"}, "PLACE_NOT_FOUND",
                     {"places": [{"name": "安坑", "foundOn": {"3": ["安坑"]}}]}, "國道 3 號")
    assert "可改查" in e.message
    resolve_conditions(ConditionsArgs(highway="3", from_="安坑", to="大溪"), AGENT_PLACES)


@pytest.mark.parametrize(("kw", "km"), [
    ({"highway": "5", "from_": "60", "to": "70"}, 60),  # US3-5
    ({"highway": "5", "from_": "70", "to": "60"}, 70),  # 起迄皆超出時取 from
    ({"highway": "5", "at": "60"}, 60),
    ({"highway": "5", "at": "60", "radius_km": "100"}, 60),  # 中心點在外，半徑再大也是錯
    ({"highway": "5", "from_": "54.4", "to": "100"}, 54.4),
    ({"highway": "5", "at": "宜蘭", "radius_km": "1"}, None),  # 對照：在範圍內
])
def test_us3_5_km_out_of_range(kw: dict[str, str], km: float | None) -> None:
    """US3-5（6a、6b）：國 5 為 0–54.3；整段或中心點在外 → KM_OUT_OF_RANGE，km 為 from 或中心點、range 為端點。"""
    if km is None:
        assert resolve(**kw).highway == "5"
        return
    assert_error(kw, "KM_OUT_OF_RANGE", {"km": km, "range": [0.0, 54.3]}, "國道 5 號", "0–54.3K")


@pytest.mark.parametrize(("kw", "code", "first"), [
    # US3-9：國 2、方向 N、不存在的名稱 → 只回方向
    ({"highway": "2", "from_": "不存在", "to": "鶯歌系統", "direction": "N"}, "INVALID_ARGUMENT", "direction"),
    # 組合錯誤先於寫法、國道、方向、名稱
    ({"highway": "4", "from_": "-5", "direction": "X"}, "INVALID_ARGUMENT", "to"),
    # 寫法先於 radiusKm 與國道
    ({"highway": "4", "at": "-5", "radius_km": "0"}, "INVALID_ARGUMENT", "at"),
    # radiusKm 先於國道
    ({"highway": "4", "at": "5", "radius_km": "0"}, "INVALID_ARGUMENT", "radiusKm"),
    # 國道先於方向
    ({"highway": "4", "from_": "0", "to": "10", "direction": "X"}, "INVALID_ARGUMENT", "highway"),
    # 省略國道且只給里程：先於方向
    ({"from_": "0", "to": "10", "direction": "X"}, "HIGHWAY_REQUIRED", None),
    # 名稱先於里程範圍
    ({"highway": "5", "from_": "大溪", "to": "70"}, "PLACE_NOT_FOUND", None),
    # 方向先於里程範圍
    ({"highway": "5", "from_": "60", "to": "70", "direction": "E"}, "INVALID_ARGUMENT", "direction"),
])
def test_us3_9_check_order(kw: dict[str, str], code: str, first: str | None) -> None:
    """US3-9：參數組合 → 範圍寫法 → 國道 → 方向 → 名稱 → 里程範圍，一次只回一種錯誤。"""
    e = error_of(**kw)
    assert e.code == code
    if first is not None:
        assert e.details["fields"] == [first]


@pytest.mark.parametrize(("value", "shown"), [("12345678", "12345678K"), ("400.5", "400.5K"), ("400.1234", "400.123K")])
def test_us3_out_of_range_message_shows_plain_number(value: str, shown: str) -> None:
    """008 FR-015：訊息中的里程不用科學記號，可直接轉述。"""
    with pytest.raises(QueryError) as exc:
        resolve_conditions(ConditionsArgs(highway="5", at=value), AGENT_PLACES)
    assert shown in exc.value.message


# ---------- US5：交流道與里程互查（resolve_places_query；data-model §3.2）----------

def places_query(**kw: str) -> ByName | ByKm:
    return resolve_places_query(PlacesArgs(**kw), AGENT_PLACES)


def places_error(kw: dict[str, str], code: str, details: dict, *keywords: str) -> QueryError:
    with pytest.raises(QueryError) as exc:
        places_query(**kw)
    e = exc.value
    assert (e.code, e.details) == (code, details), (e.code, e.details, e.message)
    assert e.message and all(k in e.message for k in keywords), e.message
    return e


@pytest.mark.parametrize(("kw", "expected"), [
    ({"name": "新竹系統"}, ByName(highway=None, text="新竹系統")),  # base、US5-1
    ({"name": "新竹系統", "highway": "3"}, ByName(highway="3", text="新竹系統")),  # US5-6
    ({"name": "臺中交流道"}, ByName(highway=None, text="臺中交流道")),  # 正規化由 find_places 處理
    ({"name": "33"}, ByName(highway=None, text="33")),  # name 不檢查里程寫法
    ({"highway": "3", "km": "33"}, ByKm(highway="3", km=33.0)),  # US5-3
    ({"highway": "3", "km": "33.5K"}, ByKm(highway="3", km=33.5)),
    ({"highway": "3", "km": "33K+500"}, ByKm(highway="3", km=33.5)),  # FR-003 公里加公尺
    ({"highway": "3", "km": "33.5 k"}, ByKm(highway="3", km=33.5)),
    ({"highway": "5", "km": "0"}, ByKm(highway="5", km=0.0)),  # 國道端點含入
    ({"highway": "5", "km": "54.3"}, ByKm(highway="5", km=54.3)),
])
def test_us5_resolve_places_query(kw: dict[str, str], expected: ByName | ByKm) -> None:
    assert places_query(**kw) == expected


@pytest.mark.parametrize("kw", [{}, {"highway": "1"}, {"name": "關西", "km": "33"},
                                {"name": "關西", "km": "33", "highway": "3"}])
def test_us5_5_name_and_km_exactly_one(kw: dict[str, str]) -> None:
    """US5-5（2a）：name 與 km 都給或都沒給 → INVALID_ARGUMENT，fields 為 ["name","km"]。"""
    places_error(kw, "INVALID_ARGUMENT", {"fields": ["name", "km"]}, "name", "km")


@pytest.mark.parametrize("value", ["-5", "+5", "33-35", "33K+1500", "33 K+500", "33K 500", "汐止", "K33", "１０",
                                   "33 公里"])
def test_us5_km_notation_error(value: str) -> None:
    """008 FR-019，2b：km 不合里程格式（含以文字開頭者）→ fields 為 ["km"]，message 附正確寫法與 + 的編碼提示。"""
    places_error({"highway": "3", "km": value}, "INVALID_ARGUMENT", {"fields": ["km"]}, "km", "33.5K", "%2B")


@pytest.mark.parametrize("kw", [{"highway": "4", "name": "關西"}, {"highway": "N1", "km": "33"}])
def test_us5_invalid_highway(kw: dict[str, str]) -> None:
    """008 FR-019，3a：highway 不是 1、2、3、5 → allowed。"""
    places_error(kw, "INVALID_ARGUMENT", {"fields": ["highway"], "allowed": ["1", "2", "3", "5"]}, "1、2、3、5")


@pytest.mark.parametrize("value", ["33", "33K+500"])
def test_us5_5_km_requires_highway(value: str) -> None:
    """US5-5（3b）：給 km 沒給 highway → HIGHWAY_REQUIRED，candidates 為空物件。"""
    places_error({"km": value}, "HIGHWAY_REQUIRED", {"candidates": {}}, "國道", "highway")


@pytest.mark.parametrize(("kw", "km", "span"), [
    ({"highway": "5", "km": "60"}, 60.0, [0.0, 54.3]),  # US5-7
    ({"highway": "5", "km": "54.301"}, 54.301, [0.0, 54.3]),
    ({"highway": "2", "km": "20.5"}, 20.5, [0.0, 20.4]),
])
def test_us5_7_km_out_of_range(kw: dict[str, str], km: float, span: list[float]) -> None:
    """US5-7（4a）：km 在國道範圍外 → KM_OUT_OF_RANGE，km 為查詢里程、range 為國道端點。"""
    places_error(kw, "KM_OUT_OF_RANGE", {"km": km, "range": span}, f"國道 {kw['highway']} 號")


@pytest.mark.parametrize(("kw", "code", "first"), [
    # 組合先於寫法、國道
    ({"highway": "4", "name": "關西", "km": "-5"}, "INVALID_ARGUMENT", ["name", "km"]),
    # 寫法先於國道
    ({"highway": "4", "km": "-5"}, "INVALID_ARGUMENT", ["km"]),
    ({"km": "abc"}, "INVALID_ARGUMENT", ["km"]),
    # 國道值先於「km 需要國道」與里程範圍
    ({"highway": "4", "km": "999"}, "INVALID_ARGUMENT", ["highway"]),
    ({"km": "999"}, "HIGHWAY_REQUIRED", None),
])
def test_us5_check_order(kw: dict[str, str], code: str, first: list[str] | None) -> None:
    """008 FR-019，data-model §3.2：組合 → 寫法 → 國道 → 里程範圍，一次只回一種錯誤。"""
    with pytest.raises(QueryError) as exc:
        places_query(**kw)
    assert exc.value.code == code
    if first is not None:
        assert exc.value.details["fields"] == first


# 「南港」在國 3、國 5 都有候選，「彰化」在國 1、國 3 都有候選；同時具備兩者的只有國 3
SHARED_NAMES: dict[str, dict[str, float]] = {
    "1": {"基隆端": 0.0, "彰化": 198.0, "高雄端": 374.0}, "2": {"機場端": 0.0, "鶯歌系統": 20.0},
    "3": {"南港": 14.0, "彰化系統": 202.0, "大鵬灣端": 431.0}, "5": {"南港系統": 0.0, "蘇澳": 54.0},
}


def test_us3_sc003_suggests_only_highways_with_both_names() -> None:
    """起迄名稱有共同的國道時，foundOn 只列共同的國道；列出只有其中一個名稱的國道會讓改查再次失敗。"""
    with pytest.raises(QueryError) as exc:
        resolve_conditions(ConditionsArgs(highway="1", from_="南港", to="彰化"), SHARED_NAMES)
    assert (exc.value.code, exc.value.details) == (
        "PLACE_NOT_FOUND", {"places": [{"name": "南港", "foundOn": {"3": ["南港"]}}]})
    assert "國道 5 號" not in exc.value.message


@pytest.mark.parametrize("places", [AGENT_PLACES, SHARED_NAMES], ids=["agent_places", "shared_names"])
def test_us3_sc003_suggested_highway_always_has_both_names(places: dict[str, dict[str, float]]) -> None:
    """窮舉「指定國道 × 任兩個名稱」：照 foundOn 改查國道後，不會再因名稱不在該國道而失敗。"""
    names = sorted({n for t in places.values() for n in t})
    suggested = 0
    for highway in places:
        for a in names:
            for b in names:
                try:
                    resolve_conditions(ConditionsArgs(highway=highway, from_=a, to=b), places)
                except QueryError as e:
                    if e.code != "PLACE_NOT_FOUND" or len(e.details["places"]) > 1:
                        continue
                    for other in e.details["places"][0]["foundOn"]:
                        suggested += 1
                        try:
                            resolve_conditions(ConditionsArgs(highway=other, from_=a, to=b), places)
                        except QueryError as again:
                            assert again.code != "PLACE_NOT_FOUND", (highway, other, a, b, again.message)
    assert suggested
