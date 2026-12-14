"""FakeTdxTransport（001 research R-11；003 research R-9）：由 fixtures/prototype-v7/*.json（預設）生成 TDX 形狀的回應。

- 預設 FIXTURE_DIR＝fixtures/prototype-v7（app、E2E、Vitest 快照皆用 v7）；fixtures/prototype-v3 只供 0.2.0 既有
  後端測試與 differential（建構時顯式傳 V3_FIXTURE_DIR）。v7 比 v3 多 EV E18 與情境 J、K。

- EV[].src 與 BOARDS → CMS 靜態看板＋CMS 即時訊息（看板位置解析自「北向 108.5K」「高架南向 28.0K」）。
- HW → Section（相鄰交流道成一段，load_places 取起迄端點）。
- VD 靜態：Prototype 無座標，以固定公式合成中心線與錨點（與 backend/tests/differential/gen_legacy_expected.py
  的 build_geometry 相同公式，故 /api/v1/geometry 與前端 legacy_geometry_expected.json 的 lines 一致，
  前端 FakeGeolocation 可沿用同一組情境座標）。國 1 另有汐五／五楊高架（11.7–69.3K）錨點。
- scenario_boards.json 依情境（X-Fixture-Scenario）逐請求注入：只影響 CMS 即時；情境看板的靜態資料一律存在
  （無訊息的看板不出 API）。情境清單取自 scenarios.json 的鍵（v7：A、B、D、H、I、J、K；J、K 的已通過看板皆為
  EV 來源看板，scenario_boards 分組為空）。
- EV 中標 late（N1，「新出現」事件）預設不出：新增事件屬資料狀態，由 E2E page.route／Vitest 快照改寫製造；
  include_late=True 只供整合測試驗證其判讀。
- 不設任何可變狀態：回應在建構時產生，fetch 回傳深拷貝；不模擬失敗、429 等資料狀態。
"""

from __future__ import annotations

import copy
import json
import math
import re
from pathlib import Path
from typing import Any

from app.config import REPO_ROOT
from app.domain.models import DEC_DIR, INC_DIR, ZH_DIR

FIXTURE_DIR = REPO_ROOT / "fixtures" / "prototype-v7"
V3_FIXTURE_DIR = REPO_ROOT / "fixtures" / "prototype-v3"  # 0.2.0 既有後端測試與 differential 專用
FIXTURE_DATA_TIME = "2026-12-12T08:43:00+08:00"  # research R-11：資料時間 08:43，前端 FakeClock 起點 08:45

ROAD_IDS = {"1": "000010", "2": "000020", "3": "000030", "5": "000050"}
ROAD_NAMES = {"1": "國道1號", "2": "國道2號", "3": "國道3號", "5": "國道5號"}
ELEVATED_ROAD_ID, ELEVATED_ROAD_NAME = "00001A", "國道1號高架"
ELEVATED_KM = (11.7, 69.3)  # 汐止系統–楊梅（汐五＋五楊高架），每 1.5 km 一個錨點

# 合成中心線：國道 → (起點 lat, lon, 基準方位角°)；同 gen_legacy_expected.GEO_START
GEO_START = {"1": (25.13, 121.74, 205.0), "2": (25.08, 121.23, 110.0), "3": (25.18, 121.69, 200.0),
             "5": (25.05, 121.62, 140.0)}
KY = 110540.0

_RE_LABEL = re.compile(r"(高架)?([南北東西])向\s*([\d.]+)K")


def _kx(lat: float) -> float:
    return 111320.0 * math.cos(math.radians(lat))


def centerline(road: str, max_km: float) -> list[tuple[float, float, float]]:
    lat, lon, b0 = GEO_START[road]
    pts = [(0.0, lat, lon)]
    km, step = 0.0, 0.5
    while km < max_km - 1e-9:
        nxt = min(max_km, km + step)
        brg = math.radians(b0 + 15.0 * math.sin((km + nxt) / 2 / 12.0))
        dist = (nxt - km) * 1000
        lat += dist * math.cos(brg) / KY
        lon += dist * math.sin(brg) / _kx(lat)
        km = nxt
        pts.append((round(km, 3), lat, lon))
    return pts


def at_km(cl: list[tuple[float, float, float]], km: float, offset_m: float = 0.0) -> tuple[float, float]:
    for a, b in zip(cl, cl[1:], strict=False):
        if a[0] <= km <= b[0]:
            t = 0.0 if b[0] == a[0] else (km - a[0]) / (b[0] - a[0])
            lat, lon = a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])
            dx, dy = (b[2] - a[2]) * _kx(lat), (b[1] - a[1]) * KY
            n = math.hypot(dx, dy) or 1.0
            rx, ry = dy / n, -dx / n  # 右側法向量
            return lat + ry * offset_m / KY, lon + rx * offset_m / _kx(lat)
    raise ValueError(f"km {km} 超出中心線")


def mile(km: float) -> str:
    """110.4 → 「110K+400」（TDX LocationMile 格式）。"""
    meters = round(km * 1000)
    return f"{meters // 1000}K+{meters % 1000:03d}"


def parse_label(label: str) -> tuple[bool, str, float]:
    m = _RE_LABEL.match(label)
    if not m:
        raise ValueError(f"無法解析看板位置：{label}")
    return bool(m.group(1)), ZH_DIR[m.group(2)], float(m.group(3))


def _data(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))["data"]


class FakeTdxTransport:
    def __init__(self, fixture_dir: Path = FIXTURE_DIR, *, include_late: bool = False) -> None:
        hw = _data(fixture_dir / "hw.json")
        events = _data(fixture_dir / "events.json")
        boards = _data(fixture_dir / "boards.json")
        scenario_boards = _data(fixture_dir / "scenario_boards.json")
        self.scenarios: tuple[str, ...] = tuple(sorted(_data(fixture_dir / "scenarios.json")))

        static: dict[str, dict[str, Any]] = {}
        base_msgs: dict[str, list[str]] = {}

        def board_id(hw_id: str, elevated: bool, d: str, km: float) -> str:
            cid = f"CMS-N{hw_id}{'H' if elevated else ''}-{d}-{km:.1f}-M{'-高架' if elevated else ''}"
            if cid not in static:
                static[cid] = {
                    "CMSID": cid,
                    "RoadID": ELEVATED_ROAD_ID if elevated else ROAD_IDS[hw_id],
                    "RoadName": ELEVATED_ROAD_NAME if elevated else ROAD_NAMES[hw_id],
                    "RoadDirection": d,
                    "LocationMile": mile(km),
                    # 無座標（PositionLat/Lon 缺）：不作折線錨點，折線只由合成 VD 決定
                }
            return cid

        for ev in events:
            if ev.get("late") and not include_late:
                continue
            for label, text in ev["src"]:
                elevated, d, km = parse_label(label)
                base_msgs.setdefault(board_id(str(ev["hw"]), elevated, d, km), []).append(text)
        for b in boards:
            cid = board_id(str(b["hw"]), False, ZH_DIR[b["dir"][0]], float(b["m"]))
            base_msgs.setdefault(cid, []).append(b["t"])
        self._scenario_msgs: dict[str, dict[str, list[str]]] = {}
        for scn, rows in scenario_boards.items():
            per: dict[str, list[str]] = {}
            for b in rows:
                # lbl（如「高架南向」）＝高架看板：同一事件的第二面來源看板（情境 D 32.0K）
                elevated = str(b.get("lbl", "")).startswith("高架")
                cid = board_id(str(b["hw"]), elevated, ZH_DIR[b["dir"][0]], float(b["m"]))
                per.setdefault(cid, []).append(b["t"])
            self._scenario_msgs[scn] = per
        self._base_msgs = base_msgs

        self._bodies: dict[str, Any] = {
            "cms_static": {"UpdateTime": FIXTURE_DATA_TIME, "CMSs": list(static.values())},
            "section": {"UpdateTime": FIXTURE_DATA_TIME, "Sections": self._sections(hw)},
            "vd_static": {"UpdateTime": FIXTURE_DATA_TIME, "VDs": self._vds(hw)},
        }
        self._live: dict[str | None, Any] = {None: self._live_body({})}
        for scn, per in self._scenario_msgs.items():
            self._live[scn] = self._live_body(per)

    # ---------- 產生 ----------

    def _live_body(self, extra: dict[str, list[str]]) -> dict[str, Any]:
        merged: dict[str, list[str]] = {cid: list(ts) for cid, ts in self._base_msgs.items()}
        for cid, ts in extra.items():
            merged.setdefault(cid, []).extend(ts)
        return {
            "UpdateTime": FIXTURE_DATA_TIME,
            "CMSLives": [
                {"CMSID": cid, "Status": 0, "Messages": [{"Type": 0, "Text": t} for t in ts],
                 "UpdateTime": FIXTURE_DATA_TIME}
                for cid, ts in merged.items()
            ],
        }

    @staticmethod
    def _sections(hw: dict[str, Any]) -> list[dict[str, Any]]:
        out = []
        for road, info in hw.items():
            ics = sorted(((n, float(k)) for n, k in info["ic"]), key=lambda x: x[1])
            for (a, ka), (b, kb) in zip(ics, ics[1:], strict=False):
                out.append({
                    "SectionID": f"FX-{road}-{len(out)}",
                    "SectionName": f"{a}-{b}",
                    "RoadID": ROAD_IDS[road],
                    "RoadName": ROAD_NAMES[road],
                    "RoadDirection": INC_DIR[road],
                    "RoadSection": {"Start": a, "End": b},
                    "SectionMile": {"StartKM": mile(ka), "EndKM": mile(kb)},
                })
        return out

    @staticmethod
    def _vds(hw: dict[str, Any]) -> list[dict[str, Any]]:
        out = []

        def add(road: str, elevated: bool, d: str, cl, kms: list[float], offset_m: float) -> None:
            for k in kms:
                km = round(k, 3)
                lat, lon = at_km(cl, km, offset_m)
                out.append({
                    "VDID": f"VD-N{road}{'H' if elevated else ''}-{d}-{km:.3f}-M-FX",
                    "RoadID": ELEVATED_ROAD_ID if elevated else ROAD_IDS[road],
                    "RoadName": ELEVATED_ROAD_NAME if elevated else ROAD_NAMES[road],
                    "LocationMile": mile(km),
                    "PositionLat": lat,
                    "PositionLon": lon,
                })

        for road, info in hw.items():
            max_km = float(info["max"])
            cl = centerline(road, max_km)
            if road == "2":
                kms = [float(k) for _, k in info["ic"]]  # 只用交流道里程：含 > 5 km 間隔
            else:
                kms = sorted({round(k * 2.0, 3) for k in range(int(max_km // 2) + 1)} | {max_km})
            add(road, False, INC_DIR[road], cl, kms, 15.0)
            add(road, False, DEC_DIR[road], cl, kms, -15.0)
            if road == "1":
                lo, hi = ELEVATED_KM
                ekms = [round(lo + i * 1.5, 3) for i in range(int((hi - lo) / 1.5) + 1)] + [hi]
                add(road, True, "S", cl, ekms, 45.0)
                add(road, True, "N", cl, ekms, -45.0)
        return out

    # ---------- TdxTransport ----------

    async def fetch(self, dataset: str, scenario: str | None = None) -> Any:
        if dataset == "cms_live":
            body = self._live.get(scenario, self._live[None])
        elif dataset in self._bodies:
            body = self._bodies[dataset]
        else:
            raise ValueError(f"未知資料集：{dataset}")
        return copy.deepcopy(body)

    async def aclose(self) -> None:
        return None
