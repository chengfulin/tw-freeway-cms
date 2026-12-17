"""T015：load_places／near_places（FR-002）與 load_polylines／elevated_ranges。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.domain.mileage import dist_m
from app.domain.models import Board, SectionRecord, VdRecord
from app.domain.places import load_places, near_places
from app.domain.polylines import elevated_ranges, load_polylines

SAMPLES = Path(__file__).resolve().parents[1] / "fixtures" / "tdx_samples"


def _sample_dir() -> Path:
    return SAMPLES


def _records(name: str) -> list[dict]:
    body = json.loads((_sample_dir() / f"{name}.json").read_text(encoding="utf-8"))
    return next(v for k, v in body.items() if not k.startswith("_") and isinstance(v, list)
                and v and isinstance(v[0], dict))


def sec(road_id: str, road_name: str, start: str, end: str, start_km: str, end_km: str) -> SectionRecord:
    return SectionRecord(road_id=road_id, road_name=road_name, start_name=start, end_name=end,
                         start_mile=start_km, end_mile=end_km)


# ---------- load_places ----------

def test_load_places_takes_surface_section_endpoints():
    places = load_places([
        sec("000010", "國道1號", "圓山", "台北", "23K+400", "25K+400"),
        sec("000010", "國道1號", "台北", "三重", "25K+999", "27K+500"),  # 同名「台北」取第一個
        sec("00001A", "國道1號高架", "汐止系統", "五股轉接道", "11K+700", "33K+300"),  # 高架不取
        sec("000020", "港西聯絡道", "港西端", "大園", "0K+000", "1K+000"),  # 聯絡道不取
        sec("000030", "國道3號", "安坑", " 中和 ", "31K+100", "35K+800"),
        sec("000050", "國道5號", "", "坪林", "4K+000", "14K+900"),  # 無名不取
        sec("000050", "國道5號", "頭城", "宜蘭", "bad", "38K+000"),  # 里程解析不出不取
        sec("000060", "國道6號", "甲", "乙", "1K+000", "2K+000"),  # 其他國道
    ])
    assert places == {
        "1": {"圓山": 23.4, "台北": 25.4, "三重": 27.5},
        "2": {},
        "3": {"安坑": 31.1, "中和": 35.8},
        "5": {"坪林": 14.9, "宜蘭": 38.0},
    }


def test_load_places_from_tdx_sample():
    rows = [
        sec(str(r["RoadID"]), str(r["RoadName"]), (r.get("RoadSection") or {}).get("Start") or "",
            (r.get("RoadSection") or {}).get("End") or "", (r.get("SectionMile") or {}).get("StartKM"),
            (r.get("SectionMile") or {}).get("EndKM"))
        for r in _records("section")
    ]
    places = load_places(rows)
    assert set(places) == {"1", "2", "3", "5"}
    # T001 真實樣本（Section 起訖名稱不帶「交流道」字尾；同名取第一個出現的里程）
    assert places["1"]["基隆端"] == pytest.approx(0.0)
    assert places["1"]["八堵"] == pytest.approx(2.6)
    assert places["2"]["機場系統"] == pytest.approx(8.6)
    assert places["3"]["汐止系統"] == pytest.approx(10.9)
    assert places["5"]["頭城"] == pytest.approx(30.3)


# ---------- near_places ----------

HW1 = {"基隆端": 0.0, "頭份": 110.4, "新竹系統": 99.6, "新竹": 95.6, "五股轉接道": 33.0, "五股": 33.3,
       "高架起點": 12.0, "汐止": 10.5}


def test_near_places_range():
    assert near_places(HW1, 106.0, 100.0) == ("頭份", "新竹系統")


def test_near_places_same_returns_single():
    assert near_places(HW1, 108.0, 107.0) == ("頭份", None)
    assert near_places(HW1, 96.0, 96.0) == ("新竹", None)


def test_near_places_excludes_transfer_and_elevated_names():
    assert near_places(HW1, 33.0, 33.0) == ("五股", None)
    assert near_places(HW1, 12.0, 12.0) == ("汐止", None)


def test_near_places_empty():
    assert near_places({}, 1.0, 2.0) == (None, None)
    assert near_places({"高架A": 1.0}, 1.0, 2.0) == (None, None)


# ---------- load_polylines ----------

def vd(vdid: str, km: str, lat: float | None, lon: float | None, road_id: str = "000010",
       road_name: str = "國道1號") -> VdRecord:
    return VdRecord(vdid=vdid, road_id=road_id, road_name=road_name, location_mile=km, lat=lat, lon=lon)


def board(cid: str, highway: str, direction: str | None, km: float, lat: float, lon: float,
          elevated: bool = False, mainline: bool = True) -> Board:
    return Board(id=cid, highway=highway, elevated=elevated, direction=direction, km=km, mainline=mainline,
                 lat=lat, lon=lon)


def test_polylines_sorted_deduped_and_grouped():
    lines = load_polylines([
        vd("VD-N1-S-2.000-M-LOOP", "2K+000", 25.002, 121.5),
        vd("VD-N1-S-1.000-M-LOOP", "1K+000", 25.001, 121.5),
        vd("VD-N1-S-1.000-M-LOOP", "1K+000", 25.001, 121.5),  # 重複
        vd("VD-N1-N-1.000-M-LOOP", "1K+000", 25.001, 121.501),
        vd("VD-N1H-S-30.000-M-LOOP", "30K+000", 25.03, 121.47, road_id="00001A", road_name="國道1號高架"),
        vd("VD-N1H-S-31.000-M-LOOP", "31K+000", 25.039, 121.47, road_id="00001A", road_name="國道1號高架"),
    ], [board("CMS-N1-N-2.0-M", "1", "N", 2.0, 25.002, 121.501)])
    by_key = {(ln.highway, ln.elevated, ln.direction): ln for ln in lines}
    assert by_key[("1", False, "S")].points == ((1.0, 25.001, 121.5), (2.0, 25.002, 121.5))
    assert by_key[("1", False, "N")].points == ((1.0, 25.001, 121.501), (2.0, 25.002, 121.501))  # 含主線看板錨點
    assert by_key[("1", True, "S")].points[0][0] == 30.0


def test_polylines_drop_invalid_anchors():
    lines = load_polylines([
        vd("VD-N3-S-1.000-M-LOOP", "1K+000", 25.001, 121.5, "000030", "國道3號"),
        vd("VD-N3-S-2.000-M-LOOP", "2K+000", 25.010, 121.5, "000030", "國道3號"),
        vd("VD-N3-S-3.000-M-LOOP", "3K+000", 30.0, 121.5, "000030", "國道3號"),  # 台灣範圍外
        vd("VD-N3-S-4.000-M-LOOP", "4K+000", None, 121.5, "000030", "國道3號"),  # 座標缺
        vd("VD-N3-S-5.000-R-LOOP", "5K+000", 25.04, 121.5, "000030", "國道3號"),  # 非主線 VDID
        vd("VD-N3-S-6.000-M-LOOP", "bad", 25.05, 121.5, "000030", "國道3號"),  # 里程壞
        vd("VD-N3L-S-7.000-M-LOOP", "7K+000", 25.06, 121.5, "000030", "國道3甲"),  # 支線
    ], [board("CMS-N3-S-1.5-R", "3", "S", 1.5, 25.005, 121.5, mainline=False),  # 非主線看板不作錨點
        board("CMS-N3-S-1.6-M", "3", None, 1.6, 25.006, 121.5)])  # 無方向不作錨點
    (line,) = lines
    assert [p[0] for p in line.points] == [1.0, 2.0]


def test_polylines_drop_misplaced_anchor():
    """與前後錨點直線距離都 > 里程差×1500＋300 m 的錨點剔除。"""
    pts = [(1.0, 25.000, 121.5), (2.0, 25.009, 121.5), (3.0, 25.200, 121.5), (4.0, 25.027, 121.5),
           (5.0, 25.036, 121.5)]
    lines = load_polylines([vd(f"VD-N1-S-{k:.3f}-M-LOOP", f"{int(k)}K+000", la, lo) for k, la, lo in pts], [])
    (line,) = lines
    assert [p[0] for p in line.points] == [1.0, 2.0, 4.0, 5.0]
    assert dist_m(25.200, 121.5, 25.009, 121.5) > 1 * 1500 + 300


def test_polylines_with_fewer_than_two_points_are_dropped():
    assert load_polylines([vd("VD-N5-S-1.000-M-LOOP", "1K+000", 25.0, 121.7, "000050", "國道5號")], []) == []


# ---------- elevated_ranges ----------

def test_elevated_ranges_from_elevated_polylines():
    lines = load_polylines([
        vd("VD-N1H-S-12.000-M-LOOP", "12K+000", 25.06, 121.64, "00001A", "國道1號高架"),
        vd("VD-N1H-S-13.000-M-LOOP", "13K+000", 25.06, 121.63, "00001A", "國道1號高架"),
        vd("VD-N1H-N-11.700-M-LOOP", "11K+700", 25.06, 121.645, "00001A", "國道1號高架"),
        vd("VD-N1H-N-12.500-M-LOOP", "12K+500", 25.06, 121.635, "00001A", "國道1號高架"),
        vd("VD-N1H-S-40.000-M-LOOP", "40K+000", 25.05, 121.3, "00001B", "國道1號高架"),
        vd("VD-N1H-S-41.000-M-LOOP", "41K+000", 25.05, 121.29, "00001B", "國道1號高架"),
        vd("VD-N1-S-1.000-M-LOOP", "1K+000", 25.001, 121.5),
        vd("VD-N1-S-2.000-M-LOOP", "2K+000", 25.002, 121.5),
    ], [])
    assert elevated_ranges(lines) == [(11.7, 13.0), (40.0, 41.0)]


def test_elevated_ranges_empty_without_elevated_lines():
    assert elevated_ranges([]) == []


# ---------- 008 highway_range（research R-15；FR-009、DEC-5）----------
# 國道範圍＝該國道全部地點（含服務區、轉接道）的最小與最大里程，與 /api/v1/highways 的 minKm／maxKm 同一定義。

HISTORY_STATIC = Path(__file__).resolve().parents[2] / ".tdx-history" / "static-2026-12-14.json"


def _fixture_highways() -> dict[str, dict]:
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    app = create_app(Settings(app_env="test", tdx_mode="fixture"), prewarm=False, configure_logs=False)
    with TestClient(app) as c:
        return {h["id"]: h for h in c.get("/api/v1/highways").json()["highways"]}


def _fixture_places() -> dict[str, dict[str, float]]:
    import asyncio

    from app.infrastructure.fake_tdx import FakeTdxTransport
    from app.infrastructure.tdx_adapters import parse_sections

    return load_places(parse_sections(asyncio.run(FakeTdxTransport().fetch("section"))))


def test_008_highway_range_same_as_highways_min_max_km_on_fixture():
    from app.domain.places import highway_range

    places, api = _fixture_places(), _fixture_highways()
    for h in ("1", "2", "3", "5"):
        assert highway_range(places, h) == (api[h]["minKm"], api[h]["maxKm"]), h


def test_008_highway_range_all_highways_start_at_zero():
    from app.domain.places import highway_range
    from tests.agent_places import AGENT_PLACES

    for places in (_fixture_places(), AGENT_PLACES):
        for h in ("1", "2", "3", "5"):
            assert highway_range(places, h)[0] == 0.0, h


def test_008_highway_range_includes_non_interchange_places():
    """最大值取全部地點（含服務區等不列入選單者）的最大里程。"""
    from app.domain.places import highway_range

    places = {"1": {"甲": 0.0, "乙": 10.0, "丙服務區": 12.5}, "2": {}, "3": {}, "5": {}}
    assert highway_range(places, "1") == (0.0, 12.5)


def test_008_us2_7_highway_range_highway_5_from_agent_places():
    """US2-7、US3-5、US5-7：國 5 的里程為 0–54.3。"""
    from app.domain.places import highway_range
    from tests.agent_places import AGENT_PLACES

    assert highway_range(AGENT_PLACES, "5") == (0.0, 54.3)


@pytest.mark.skipif(not HISTORY_STATIC.exists(),
                    reason=f"缺 {HISTORY_STATIC.name}（tools/tdx_history.py fetch 2026-12-14）")
def test_008_agent_places_match_tdx_history():
    """008 T012：測試用地點表的里程與 TDX 2026-12-14 靜態資料一致，且含各國道的起點與終點。"""
    from app.infrastructure.tdx_adapters import parse_sections
    from tests.agent_places import AGENT_PLACES

    hist = load_places(parse_sections(json.loads(HISTORY_STATIC.read_text(encoding="utf-8"))["section"]))
    for h, table in AGENT_PLACES.items():
        assert table == {n: hist[h][n] for n in table}, h
        assert (min(table.values()), max(table.values())) == (min(hist[h].values()), max(hist[h].values())), h
