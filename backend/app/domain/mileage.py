"""里程、道路對照與文字正規化（移植舊 freeway_cms.py：parse_mile、road_of、norm_text、dist_m）。"""

from __future__ import annotations

import math
import re
import unicodedata

from app.domain.models import HighwayId

# RoadID → (國道編號, 是否高架)。國 1 的汐五／五楊高架與平面共用里程（FR-001：只收國 1／2／3／5 主線）。
ROADS: dict[str, tuple[HighwayId, bool]] = {
    "000010": ("1", False),
    "00001A": ("1", True),
    "00001B": ("1", True),
    "000020": ("2", False),
    "000030": ("3", False),
    "000050": ("5", False),
}
# 國 2／3／5 的 RoadID 與聯絡道共用：RoadName 須完全相符
ROAD_NAMES: dict[str, str] = {"000020": "國道2號", "000030": "國道3號", "000050": "國道5號"}

_RE_MILE = re.compile(r"\s*(\d+)K\+(\d+)")
_RE_SPACE = re.compile(r"\s+")


def parse_mile(s: str | None) -> float | None:
    """「110K+400」→ 110.4；其他格式（含「31.2K」）為 None（同舊檔）。"""
    m = _RE_MILE.match(s or "")
    return int(m.group(1)) + int(m.group(2)) / 1000 if m else None


def road_of(road_id: str | None, road_name: str | None) -> tuple[HighwayId, bool] | None:
    """(國道編號, 是否高架)；非國 1／2／3／5 主線為 None。"""
    rid = road_id or ""
    if rid not in ROADS:
        return None
    if rid in ROAD_NAMES and (road_name or "") != ROAD_NAMES[rid]:
        return None
    return ROADS[rid]


def norm_text(s: str | None) -> str:
    """NFKC、去「(圖)」、合併空白。"""
    s = unicodedata.normalize("NFKC", s or "").replace("(圖)", " ")
    return _RE_SPACE.sub(" ", s).strip()


def dist_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """等距圓柱近似的兩點距離（公尺）。"""
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return math.hypot(x, y) * 6371000
