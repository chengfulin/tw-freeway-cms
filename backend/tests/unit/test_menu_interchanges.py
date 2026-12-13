"""spec 偏離 D-14：起迄選單排除非出入口點；看板判讀與「最近交流道」仍用全量地點（SC-005）。"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from app.application.datasets import StaticData
from app.application.master_data_service import MasterDataService
from app.domain.interpret import interpret, match_places
from app.domain.models import Board
from app.domain.places import is_menu_interchange, near_places

# 名稱取自 T001／T123 真實 TDX Section（2026-12-12）
EXCLUDED = [
    "中壢服務區", "湖口服務區",  # 服務區
    "木柵休息站", "寶山休息站",  # 休息站
    "五股轉接道", "泰山轉接道",  # 轉接道
    "中壢轉接一", "中壢轉接二",  # 轉接一／二
    "高公局",  # 高公局
    "高架汐止端", "高架楊梅端",  # 「高架…端」
]
KEPT = ["汐止系統", "高雄端", "基隆端", "大鵬灣端", "坪林交控", "汐止", "五股", "中壢", "古坑(北)", "桃園機場", "高雄"]


@pytest.mark.parametrize("name", EXCLUDED)
def test_menu_excludes_non_exit_points(name):
    assert not is_menu_interchange(name)


@pytest.mark.parametrize("name", KEPT)
def test_menu_keeps_exits_systems_and_termini(name):
    assert is_menu_interchange(name)


HW1 = {"基隆端": 0.0, "汐止": 10.5, "汐止系統": 11.5, "高架汐止端": 14.0, "五股轉接道": 32.1, "五股": 33.1,
       "高公局": 34.3, "泰山轉接道": 36.0, "林口": 41.5, "中壢服務區": 55.1, "內壢": 57.0, "中壢轉接一": 58.65,
       "中壢": 62.4, "高雄端": 374.4}
HW5 = {"南港系統": 0.0, "石碇": 4.0, "坪林交控": 14.7, "頭城": 30.3, "蘇澳": 54.2}


class _Datasets:
    async def static(self) -> StaticData:
        return StaticData(boards={}, places={"1": dict(HW1), "2": {}, "3": {}, "5": dict(HW5)}, lines=(),
                          elevated_ranges=((12.0, 70.5),), fetched_at=datetime(2026, 12, 12, tzinfo=UTC),
                          stale_from_cache=False)


async def test_master_data_filters_menu_but_keeps_km_range():
    md = await MasterDataService(_Datasets()).highways()  # type: ignore[arg-type]
    h1 = next(h for h in md.highways if h.id == "1")
    names = [n for n, _ in h1.interchanges]
    assert names == ["基隆端", "汐止", "汐止系統", "五股", "林口", "內壢", "中壢", "高雄端"]
    assert (h1.min_km, h1.max_km) == (0.0, 374.4)
    h5 = next(h for h in md.highways if h.id == "5")
    assert [n for n, _ in h5.interchanges] == ["南港系統", "石碇", "坪林交控", "頭城", "蘇澳"]
    assert h5.max_km == pytest.approx(54.2)


def test_interpretation_still_matches_full_place_names():
    """選單過濾不影響判讀：全量地點中的轉接道、服務區仍可被看板文字匹配。"""
    m = match_places("五股轉接道至中壢服務區 壅塞", HW1)
    assert m is not None and (m[1], m[2]) == (32.1, 55.1)
    b = Board(id="b", highway="1", elevated=False, direction="S", km=30.0, mainline=True, lat=0.0, lon=0.0)
    w = interpret("五股轉接道至中壢服務區 壅塞", b, {"1": HW1})
    assert (w.km_from, w.km_to) == (32.1, 55.1)


def test_near_places_uses_menu_interchanges_only():
    """002 CR-02：事件位置的最近交流道只取選單交流道（服務區、高公局等不取）。"""
    assert near_places(HW1, 55.0, 34.5) == ("內壢", "五股")
    # 33–35K 都屬五股路段：只標「五股」（使用者實機回報 2026-12-13）
    assert near_places(HW1, 33.0, 35.0) == ("五股", None)
