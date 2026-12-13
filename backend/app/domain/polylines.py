"""國道折線主資料（移植舊 load_polylines）與平面／高架重疊里程範圍（research R-7、FR-003、FR-060）。"""

from __future__ import annotations

import re
from collections.abc import Iterable

from app.domain.mileage import dist_m, parse_mile, road_of
from app.domain.models import Board, Polyline, VdRecord

_RE_VDID = re.compile(r"VD-N\d+H?-([NSEW])-[\d.]+-M")


def _in_taiwan(lat: float, lon: float) -> bool:
    return 21 < lat < 26.5 and 119 < lon < 123


def load_polylines(vds: Iterable[VdRecord], boards: Iterable[Board]) -> list[Polyline]:
    """以 VD 偵測器與主線 CMS 的座標＋里程為錨點，每條國道每方向（平面／高架分開）一條折線。"""
    groups: dict[tuple, list[tuple[float, float, float]]] = {}
    for v in vds:
        road = road_of(v.road_id, v.road_name)
        m = _RE_VDID.match(v.vdid or "")
        km = parse_mile(v.location_mile)
        if not road or not m or km is None:
            continue
        try:
            lat, lon = float(v.lat), float(v.lon)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            continue
        groups.setdefault((road[0], road[1], m.group(1)), []).append((km, lat, lon))
    for b in boards:
        if b.mainline and b.direction:
            groups.setdefault((b.highway, b.elevated, b.direction), []).append((b.km, b.lat, b.lon))

    lines: list[Polyline] = []
    for (highway, elevated, direction), raw in groups.items():
        pts = sorted({p for p in raw if _in_taiwan(p[1], p[2])})
        # 剔除座標明顯錯置的錨點：與前後錨點的直線距離都遠大於里程差
        good = []
        for i, p in enumerate(pts):
            neighbours = [q for q in (pts[i - 1] if i else None, pts[i + 1] if i + 1 < len(pts) else None) if q]
            if neighbours and all(dist_m(p[1], p[2], q[1], q[2]) > abs(p[0] - q[0]) * 1500 + 300 for q in neighbours):
                continue
            good.append(p)
        if len(good) >= 2:
            lines.append(Polyline(highway=highway, elevated=elevated, direction=direction, points=tuple(good)))
    return lines


MAX_ANCHOR_GAP_KM = 5.0  # 錨點間隔超過此值不內插（同舊 project），視為高架中斷


def elevated_ranges(lines: Iterable[Polyline]) -> list[tuple[float, float]]:
    """國 1 高架折線的里程範圍（兩方向聯集、重疊者合併），依里程升冪。

    汐五與五楊高架同屬國 1 高架、同方向會落在同一條折線；錨點間隔 > 5 km 處視為中斷、分成兩段。
    """
    spans: list[tuple[float, float]] = []
    for ln in lines:
        if ln.highway != "1" or not ln.elevated or not ln.points:
            continue
        start = prev = ln.points[0][0]
        for km, _, _ in ln.points[1:]:
            if km - prev > MAX_ANCHOR_GAP_KM:
                spans.append((start, prev))
                start = km
            prev = km
        spans.append((start, prev))
    spans.sort()
    out: list[tuple[float, float]] = []
    for lo, hi in spans:
        if out and lo <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], hi))
        else:
            out.append((lo, hi))
    return out
