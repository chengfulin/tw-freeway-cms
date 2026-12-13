"""TDX 資料集 JSON → 領域物件（research R-2；輸出形狀同舊 load_boards／load_places／load_polylines／load_live）。

欄位名稱依 research R-2 預期（MOTC 2.0 標準 JSON 化）；T001 真實樣本未就緒前以 T002 暫定樣本驗證。
- CMS 靜態 → {CMSID: Board}（舊 load_boards）
- CMS 即時 → (資料時間, [(Board, 原文, Type)])（舊 load_live 的取訊息部分；判讀由 Application 呼叫 domain）
- Section → [SectionRecord]（交 domain.places.load_places）
- VD 靜態 → [VdRecord]（交 domain.polylines.load_polylines）
資料時間：取根層 UpdateTime；根層沒有時取各筆 UpdateTime 最大值；一律轉 Asia/Taipei（R-2 第 4 點）。
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from app.domain.mileage import parse_mile, road_of
from app.domain.models import DIR_ZH, Board, SectionRecord, VdRecord

TAIPEI = ZoneInfo("Asia/Taipei")
_RE_MAINLINE = re.compile(r"CMS-N\d+H?-[NSEW]-[\d.]+-M(?!\()")
_LIST_KEYS = {
    "cms_static": ("CMSs", "CMSList"),
    "cms_live": ("CMSLives", "CMSLiveList"),
    "section": ("Sections", "SectionList"),
    "vd_static": ("VDs", "VDList"),
}


class AdapterError(ValueError):
    """回應形狀不符預期（找不到紀錄陣列等）。"""


def records(body: Any, dataset: str) -> list[dict[str, Any]]:
    """取出紀錄陣列：根為陣列、或根物件的已知鍵（CMSs…）、或第一個「物件陣列」值。"""
    if isinstance(body, list):
        return [r for r in body if isinstance(r, dict)]
    if not isinstance(body, dict):
        raise AdapterError(f"{dataset}：根節點不是物件或陣列")
    for key in _LIST_KEYS.get(dataset, ()):
        if isinstance(body.get(key), list):
            return [r for r in body[key] if isinstance(r, dict)]
    for key, value in body.items():
        if not key.startswith("_") and isinstance(value, list) and all(isinstance(r, dict) for r in value):
            return value
    raise AdapterError(f"{dataset}：找不到紀錄陣列")


def _str(v: Any) -> str:
    return "" if v is None else str(v)


def _nested(rec: dict[str, Any], key: str, sub: str) -> str:
    v = rec.get(key)
    return _str(v.get(sub)) if isinstance(v, dict) else ""


def _float(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_time(s: Any) -> datetime | None:
    if not isinstance(s, str) or not s:
        return None
    try:
        t = datetime.fromisoformat(s)
    except ValueError:
        return None
    if t.tzinfo is None:
        t = t.replace(tzinfo=TAIPEI)  # TDX 時間皆為台灣時間
    return t.astimezone(TAIPEI)


# ---------- CMS 靜態 ----------

def parse_cms_static(body: Any) -> dict[str, Board]:
    boards: dict[str, Board] = {}
    for rec in records(body, "cms_static"):
        road = road_of(_str(rec.get("RoadID")), _str(rec.get("RoadName")))
        cid = _str(rec.get("CMSID"))
        km = parse_mile(_str(rec.get("LocationMile")))
        if not road or not cid or km is None:
            continue
        lat, lon = _float(rec.get("PositionLat")), _float(rec.get("PositionLon"))
        if lat is None or lon is None:
            lat = lon = 0.0
        d = _str(rec.get("RoadDirection"))
        boards[cid] = Board(
            id=cid,
            highway=road[0],
            elevated=road[1] or cid.endswith("-高架"),
            direction=d if d in DIR_ZH else None,  # type: ignore[arg-type]
            km=km,
            mainline=bool(_RE_MAINLINE.match(cid)),
            lat=lat,
            lon=lon,
            section="–".join(filter(None, (_nested(rec, "RoadSection", "Start"), _nested(rec, "RoadSection", "End")))),
        )
    return boards


# ---------- CMS 即時 ----------

@dataclass(frozen=True, slots=True)
class LiveRecord:
    board: Board
    text: str
    type: str | None


@dataclass(frozen=True, slots=True)
class LiveData:
    data_time: datetime | None  # Asia/Taipei；回應無任何 UpdateTime 時為 None
    records: tuple[LiveRecord, ...]


def _messages(rec: dict[str, Any]) -> list[dict[str, Any]]:
    msgs = rec.get("Messages")
    if isinstance(msgs, dict):  # {"Message": [...]} 或單一訊息物件
        inner = next((v for v in msgs.values() if isinstance(v, list)), None)
        msgs = inner if inner is not None else [msgs]
    if not isinstance(msgs, list):
        return []
    return [m for m in msgs if isinstance(m, dict)]


def live_data_time(body: Any, recs: Iterable[dict[str, Any]]) -> datetime | None:
    root = parse_time(body.get("UpdateTime")) if isinstance(body, dict) else None
    if root is not None:
        return root
    times = [t for t in (parse_time(r.get("UpdateTime")) for r in recs) if t is not None]
    return max(times) if times else None


def parse_cms_live(body: Any, boards: dict[str, Board]) -> LiveData:
    recs = records(body, "cms_live")
    out: list[LiveRecord] = []
    for rec in recs:
        board = boards.get(_str(rec.get("CMSID")))
        status = rec.get("Status")
        if board is None or (status is not None and _str(status) != "0") or _str(rec.get("MessageStatus")) == "0":
            continue
        for m in _messages(rec):
            t = m.get("Type")
            out.append(LiveRecord(board=board, text=_str(m.get("Text")), type=None if t is None else _str(t)))
    return LiveData(data_time=live_data_time(body, recs), records=tuple(out))


# ---------- Section／VD ----------

def parse_sections(body: Any) -> list[SectionRecord]:
    return [
        SectionRecord(
            road_id=_str(rec.get("RoadID")),
            road_name=_str(rec.get("RoadName")),
            start_name=_nested(rec, "RoadSection", "Start"),
            end_name=_nested(rec, "RoadSection", "End"),
            start_mile=_nested(rec, "SectionMile", "StartKM") or None,
            end_mile=_nested(rec, "SectionMile", "EndKM") or None,
        )
        for rec in records(body, "section")
    ]


def parse_vds(body: Any) -> list[VdRecord]:
    return [
        VdRecord(
            vdid=_str(rec.get("VDID")),
            road_id=_str(rec.get("RoadID")),
            road_name=_str(rec.get("RoadName")),
            location_mile=_str(rec.get("LocationMile")) or None,
            lat=_float(rec.get("PositionLat")),
            lon=_float(rec.get("PositionLon")),
        )
        for rec in records(body, "vd_static")
    ]
