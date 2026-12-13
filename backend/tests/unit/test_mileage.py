"""T010：parse_mile／road_of／norm_text／dist_m（FR-001；research R-3 移植）。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.mileage import dist_m, norm_text, parse_mile, road_of

SAMPLES = Path(__file__).resolve().parents[1] / "fixtures" / "tdx_samples"


def _sample_dir() -> Path:
    """T001 真實 TDX 樣本（tools/tdx_smoke.py 截取）。"""
    return SAMPLES


def _records(name: str) -> list[dict]:
    body = json.loads((_sample_dir() / f"{name}.json").read_text(encoding="utf-8"))
    return next(v for k, v in body.items() if not k.startswith("_") and isinstance(v, list)
                and v and isinstance(v[0], dict))


# ---------- parse_mile ----------

@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("110K+400", 110.4),
        ("0K+000", 0.0),
        ("374K+300", 374.3),
        (" 12K+5", 12.005),
        ("12K+050", 12.05),
        ("1K+999", 1.999),
        # 舊工具只認「nK+m」：「31.2K」「110K」不是 LocationMile 格式 → None（與舊檔一致，SC-005）
        ("31.2K", None),
        ("110K", None),
        ("K+400", None),
        ("", None),
        (None, None),
    ],
)
def test_parse_mile(text, expected):
    result = parse_mile(text)
    if expected is None:
        assert result is None
    else:
        assert result == pytest.approx(expected)


# ---------- road_of（FR-001：只收國 1／2／3／5 主線）----------

@pytest.mark.parametrize(
    ("road_id", "road_name", "expected"),
    [
        ("000010", "國道1號", ("1", False)),
        ("00001A", "國道1號高架", ("1", True)),  # 汐五高架
        ("00001B", "國道1號高架", ("1", True)),  # 五楊高架
        ("000020", "國道2號", ("2", False)),
        ("000030", "國道3號", ("3", False)),
        ("000050", "國道5號", ("5", False)),
        # 國 2／3／5 與聯絡道共用 RoadID：以 RoadName 排除
        ("000020", "港西聯絡道", None),
        ("000030", "國道3甲", None),
        ("000050", "", None),
        # 其他國道與支線不收
        ("000040", "國道4號", None),
        ("000060", "國道6號", None),
        ("000080", "國道8號", None),
        ("", "國道1號", None),
    ],
)
def test_road_of(road_id, road_name, expected):
    assert road_of(road_id, road_name) == expected


def test_road_of_on_tdx_section_sample():
    """T001 真實樣本的 RoadName 字串：主線收、聯絡道排除。

    真實 Section 全量無聯絡道紀錄；聯絡道案例取自 VD 靜態（000030「南港聯絡道」，冒煙另見 CMS 000030「港西聯絡道」）。
    """
    kept, dropped = set(), set()
    for r in _records("section") + _records("vd_static"):
        road = road_of(str(r.get("RoadID", "")), str(r.get("RoadName", "")))
        (kept if road else dropped).add((r["RoadID"], r["RoadName"]))
    assert ("000020", "國道2號") in kept
    assert ("000030", "國道3號") in kept
    assert ("000050", "國道5號") in kept
    assert ("000030", "南港聯絡道") in dropped
    assert all(name.startswith("國道") for _, name in kept)


def test_road_of_on_tdx_cms_sample_keeps_all_mainline_highways():
    highways = {road_of(str(r["RoadID"]), str(r["RoadName"])) for r in _records("cms_static")}
    assert {("1", False), ("1", True), ("2", False), ("3", False), ("5", False)} <= highways


# ---------- norm_text ----------

@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("國１北向９６Ｋ事故", "國1北向96K事故"),  # NFKC 全形 → 半形
        ("國1北向96K(圖)事故", "國1北向96K 事故"),  # 去「(圖)」
        ("國1北向96K（圖）事故", "國1北向96K 事故"),  # 全形括號經 NFKC 後同樣去除
        ("  國1  北向\n96K　事故  ", "國1 北向 96K 事故"),  # 合併空白、去頭尾
        ("", ""),
        (None, ""),
    ],
)
def test_norm_text(text, expected):
    assert norm_text(text) == expected


@given(st.text())
def test_norm_text_idempotent(s):
    once = norm_text(s)
    assert norm_text(once) == once


@given(st.text())
def test_norm_text_has_no_outer_or_repeated_whitespace(s):
    out = norm_text(s)
    assert out == out.strip()
    assert "  " not in out
    assert "(圖)" not in out


# ---------- dist_m ----------

def test_dist_m_zero_and_one_degree_latitude():
    assert dist_m(25.0, 121.5, 25.0, 121.5) == 0.0
    assert dist_m(25.0, 121.5, 26.0, 121.5) == pytest.approx(111195, rel=1e-3)


def test_dist_m_symmetric():
    a, b = (25.03, 121.56), (24.95, 121.42)
    assert dist_m(*a, *b) == pytest.approx(dist_m(*b, *a))
