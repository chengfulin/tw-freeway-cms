"""008 domain/query.py 的單元測試（FR-002、FR-006、FR-008；data-model §2～§4）。

ISP 分割表（§TR-7）；每個 story 新增的案例補進此表。

| 特徵 | blocks | base |
|---|---|---|
| C1 範圍寫法 | a 起迄皆純數字里程｜b 名稱（US2）｜c at＋radiusKm（US2）｜d K 寫法（US2）｜e 格式錯誤（US3） | a |
| C2 起迄順序 | a from < to｜b from > to｜c from = to | a |
| C3 direction | a 省略｜b both｜c 遞增方向（S／E）｜d 遞減方向（N／W）｜e 不屬該國道（US3） | a |
| C4 國道 | a 南北向（1、3、5）｜b 東西向（2）｜c 省略（US2／US3）｜d 非 1、2、3、5（US3） | a |
| C5 範圍與國道端點 | a 在國道範圍內｜b 部分超出（截斷，US2）｜c 完全在外（US3） | a |
| C6 小數位數 | a 3 位以內｜b 超過 3 位（取到 3 位） | a |

US1 案例：base、C2b（US1-3）、C2c、C3b、C3c、C3d（US1-4 含 C3a）、C4b、C6b。
US1 最小版尚未支援的 block（C1b～e、C3e、C4c～d、C5b～c）以 test_us1_minimal_unsupported_inputs_raise 確認
不會悄悄回 200；US2、US3 實作時以各自的案例取代該測試的對應參數。
"""

from __future__ import annotations

import pytest

from app.domain.query import ConditionsArgs, ResolvedQuery, resolve_conditions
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
    {"highway": "1", "from_": "汐止", "to": "林口"},  # C1b 名稱（US2）
    {"highway": "1", "at": "10"},  # C1c at（US2）
    {"highway": "1", "at": "10", "radius_km": "5"},
    {"highway": "3", "from_": "33.5K", "to": "35"},  # C1d K 寫法（US2）
    {"highway": "3", "from_": "33K+500", "to": "35"},
    {"highway": "1", "from_": "-5", "to": "10"},  # C1e 格式錯誤（US3）
    {"highway": "1", "from_": "33-35", "to": "40"},
    {"highway": "1", "from_": "１０", "to": "20"},  # 全形數字不是里程
    {"highway": "2", "from_": "0", "to": "10", "direction": "N"},  # C3e 不屬該國道（US3）
    {"from_": "10", "to": "20"},  # C4c 省略國道（US3）
    {"highway": "4", "from_": "10", "to": "20"},  # C4d（US3）
    {"highway": "5", "from_": "50", "to": "60"},  # C5b 截斷（US2）
    {"highway": "5", "from_": "60", "to": "70"},  # C5c 完全在外（US3）
    {"highway": "1", "from_": "10"},  # 缺一端（US3）
])
def test_us1_minimal_unsupported_inputs_raise(kw: dict[str, str]) -> None:
    """US1 最小版：尚未支援的輸入一律拋出（路由回 500），不悄悄回錯誤的 200。US2、US3 取代對應參數。"""
    with pytest.raises(NotImplementedError):
        resolve(**kw)
