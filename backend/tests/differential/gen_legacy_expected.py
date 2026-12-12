"""舊工具期望值產生器（T007；research R-3、SC-005）。

以 importlib 載入環境變數 LEGACY_FREEWAY_CMS_PATH 指定的舊 freeway_cms.py（repo 外；路徑只由此變數
提供、不寫死、也不寫進輸出檔），對一組固定輸入離線產生：

- backend/tests/differential/legacy_expected.json：classify／interpret／build_events／near_places／parse_mile
- frontend/tests/unit/fixtures/legacy_geometry_expected.json：project／locate（前端 TS 差分）

固定輸入：
1. fixtures/prototype-v3/ 全部看板原文（EV[].src、BOARDS、scenario_boards）；交流道表取 HW。
2. backend/tests/fixtures/tdx_samples/ 的 TDX 樣本訊息：真實樣本（T001）存在時優先，否則用
   provisional/ 暫定樣本（T002）。輸出 `_inputs.tdx_samples.provisional` 標明來源，取得真實樣本後須重跑。
3. 本檔手寫的邊界句（D-5 a～i 相關句型、排除字、別條國道、出入口、旅行時間…）。
4. 幾何：Prototype 無座標，故以固定公式合成各國道各方向（國 1 另含高架）的折線錨點與情境 A–I
   的查詢座標（情境里程取自 SCN.pos）；折線與查詢點一併寫入期望檔，TS 測試自帶輸入、不依賴本檔。

用法（backend/ 目錄）：
    LEGACY_FREEWAY_CMS_PATH=/path/to/freeway_cms.py uv run python tests/differential/gen_legacy_expected.py

變數未設或檔案不存在 → 印出原因、結束碼 2（T007「阻塞：待使用者提供舊檔路徑」）。
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import os
import re
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

BACKEND = Path(__file__).resolve().parents[2]
REPO = BACKEND.parent
FIXTURES = REPO / "fixtures" / "prototype-v3"
TDX_SAMPLES = BACKEND / "tests" / "fixtures" / "tdx_samples"
OUT_BACKEND = BACKEND / "tests" / "differential" / "legacy_expected.json"
OUT_GEOMETRY = REPO / "frontend" / "tests" / "unit" / "fixtures" / "legacy_geometry_expected.json"

ZH_DIR = {"北": "N", "南": "S", "東": "E", "西": "W"}
LEGACY_CATS = ("incident", "congestion", "work")  # 舊 load_live 只對這三類判讀位置


# ---------- 載入舊檔 ----------

def load_legacy() -> tuple[ModuleType, str]:
    path = os.environ.get("LEGACY_FREEWAY_CMS_PATH")
    if not path:
        raise SystemExit("阻塞：未設定環境變數 LEGACY_FREEWAY_CMS_PATH（舊 freeway_cms.py 路徑）")
    p = Path(path).expanduser()
    if not p.is_file():
        raise SystemExit("阻塞：LEGACY_FREEWAY_CMS_PATH 指向的檔案不存在")
    spec = importlib.util.spec_from_file_location("legacy_freeway_cms", p)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["legacy_freeway_cms"] = mod
    spec.loader.exec_module(mod)
    return mod, hashlib.sha256(p.read_bytes()).hexdigest()


def read_json(p: Path) -> Any:
    return json.loads(p.read_text(encoding="utf-8"))


def sha256_of(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


# ---------- 固定輸入：Prototype fixture ----------

def make_board(bid: str, road: str, direction: str | None, km: float, elevated: bool) -> dict:
    return {
        "id": bid, "road": road, "elevated": elevated, "dir": direction, "km": km,
        "mainline": True, "lat": 0.0, "lon": 0.0, "section": "",
    }


def parse_board_label(label: str) -> tuple[bool, str | None, float]:
    """「高架南向 28.0K」→ (True, 'S', 28.0)。"""
    m = re.match(r"(高架)?([南北東西])向\s*([\d.]+)K", label)
    if not m:
        raise ValueError(f"無法解析看板位置：{label}")
    return bool(m.group(1)), ZH_DIR[m.group(2)], float(m.group(3))


def fixture_inputs() -> tuple[list[dict], dict[str, dict[str, float]]]:
    hw = read_json(FIXTURES / "hw.json")["data"]
    places = {k: {name: float(km) for name, km in v["ic"]} for k, v in hw.items()}
    items: list[dict] = []
    for ev in read_json(FIXTURES / "events.json")["data"]:
        for i, (label, text) in enumerate(ev["src"]):
            elev, d, km = parse_board_label(label)
            items.append({
                "id": f"EV:{ev['id']}:{i}", "text": text, "type": None,
                "board": make_board(f"fx-{ev['id']}-{i}", str(ev["hw"]), d, km, elev),
            })
    for i, b in enumerate(read_json(FIXTURES / "boards.json")["data"]):
        d = ZH_DIR[b["dir"][0]]
        items.append({
            "id": f"BOARDS:{i}", "text": b["t"], "type": None, "kind": b["kind"],
            "board": make_board(f"fx-board-{i}", str(b["hw"]), d, float(b["m"]), False),
        })
    for scn, rows in read_json(FIXTURES / "scenario_boards.json")["data"].items():
        for i, b in enumerate(rows):
            d = ZH_DIR[b["dir"][0]]
            elev = str(b.get("lbl", "")).startswith("高架")
            items.append({
                "id": f"SCN:{scn}:{i}", "text": b["t"], "type": None,
                "board": make_board(f"fx-scn-{scn}-{i}", str(b["hw"]), d, float(b["m"]), elev),
            })
    return items, places


# ---------- 固定輸入：TDX 樣本 ----------

def _records(body: Any) -> list[dict]:
    if isinstance(body, dict) and "body" in body and "_sample" in body:
        body = body["body"]
    if isinstance(body, list):
        return body
    for k, v in body.items():
        if not k.startswith("_") and isinstance(v, list) and v and isinstance(v[0], dict):
            return v
    return []


def tdx_inputs(legacy: ModuleType) -> tuple[list[dict], dict[str, dict[str, float]], dict]:
    real = all((TDX_SAMPLES / f"{n}.json").is_file() for n in ("cms_static", "cms_live", "section"))
    base = TDX_SAMPLES if real else TDX_SAMPLES / "provisional"

    def road_of(rec: dict) -> tuple[str, bool] | None:  # 同舊 road_of，來源改 JSON
        rid = str(rec.get("RoadID", ""))
        if rid not in legacy.ROADS:
            return None
        if rid in legacy.ROAD_NAMES and str(rec.get("RoadName", "")) != legacy.ROAD_NAMES[rid]:
            return None
        return legacy.ROADS[rid]

    boards: dict[str, dict] = {}
    for r in _records(read_json(base / "cms_static.json")):
        road, cid = road_of(r), str(r.get("CMSID", ""))
        km = legacy.parse_mile(r.get("LocationMile"))
        if not road or not cid or km is None:
            continue
        d = r.get("RoadDirection")
        boards[cid] = make_board(cid, road[0], d if d in legacy.DIR_ZH else None, km, road[1] or cid.endswith("-高架"))

    places: dict[str, dict[str, float]] = {k: {} for k in legacy.INC_DIR}
    for r in _records(read_json(base / "section.json")):
        road = road_of(r)
        if not road or road[1]:
            continue
        for name_tag, km_tag in (("Start", "StartKM"), ("End", "EndKM")):
            name = str((r.get("RoadSection") or {}).get(name_tag) or "").strip()
            km = legacy.parse_mile((r.get("SectionMile") or {}).get(km_tag))
            if name and km is not None:
                places[road[0]].setdefault(name, km)

    items: list[dict] = []
    for r in _records(read_json(base / "cms_live.json")):
        board = boards.get(str(r.get("CMSID", "")))
        msgs = r.get("Messages")
        if isinstance(msgs, dict):
            msgs = next((v for v in msgs.values() if isinstance(v, list)), [msgs])
        if not board or not isinstance(msgs, list):
            continue
        for i, m in enumerate(msgs):
            text = legacy.norm_text(m.get("Text"))
            if text:
                t = m.get("Type")
                items.append({
                    "id": f"TDX:{board['id']}:{i}", "text": text, "type": None if t is None else str(t),
                    "board": board,
                })
    meta = {
        "dir": str(base.relative_to(REPO)),
        "provisional": not real,
        "files": {n: sha256_of(base / f"{n}.json") for n in ("cms_static", "cms_live", "section")},
    }
    return items, places, meta


# ---------- 固定輸入：手寫邊界句 ----------

# (id, 看板國道, 方向, 看板里程, 高架, 原文, Type, 說明)
BOUNDARY: list[tuple[str, str, str | None, float, bool, str, str | None, str]] = [
    ("B01", "1", "S", 37.5, False, "國1南向39-41K 強風", None, "D-5 c 天候判讀位置"),
    ("B02", "1", "N", 101.3, False, "新竹出口車多", None, "D-5 d 只命中單一出口"),
    ("B03", "1", "N", 101.3, False, "新竹出口 車多壅塞", None, "D-5 d"),
    ("B04", "1", "S", 20.0, False, "內湖至圓山 壅塞", None, "甲至乙區間"),
    ("B05", "1", "N", 103.0, False, "國3南向31-34K壅塞 車速20以下", None, "D-5 e 別條國道"),
    ("B06", "1", "N", 109.0, False, "往新竹 8分鐘", None, "D-5 f 旅行時間新句型"),
    ("B07", "3", "S", 30.0, False, "安坑-中和 4分鐘", None, "D-5 f"),
    ("B08", "1", "N", 109.0, False, "至新竹約 8 分", None, "舊旅行時間句型"),
    ("B09", "1", "N", 109.0, False, "新竹 8分", "1", "Type=1 旅行時間"),
    ("B10", "1", "N", 98.6, False, "國1北向96K事故 1死2傷", None, "排除字 死／傷"),
    ("B11", "1", "N", 98.6, False, "12月10日起 夜間施工", None, "排除字 月 與施工"),
    ("B12", "1", "N", 98.6, False, "國1北向96K 散落物", None, "D-5 b 障礙"),
    ("B13", "1", "N", 98.6, False, "國1北向96K 掉落物 注意", None, "D-5 b 障礙"),
    ("B14", "1", "N", 98.6, False, "國1北向95.5K 火燒車", None, "D-5 b 事故"),
    ("B15", "1", "N", 98.6, False, "國1北向95K 車禍 佔用外側車道", None, "D-5 b 事故"),
    ("B16", "1", "N", 98.6, False, "北向95K 故障車 佔用路肩", None, "D-5 b 障礙、無國道前綴"),
    ("B17", "3", "S", 29.5, False, "注意車距 減速慢行", None, "D-6 宣導"),
    ("B18", "3", "S", 30.6, False, "注意側風 減速慢行", None, "天候、無里程"),
    ("B19", "1", "N", 105.0, False, "天雨路滑 減速慢行", None, "天候、無里程"),
    ("B20", "1", "S", 26.0, False, "國1高架南向30K 事故", None, "層別 高架"),
    ("B21", "1", "S", 26.0, False, "國1平面南向25K 施工", None, "層別 平面"),
    ("B22", "1", "S", 26.0, True, "前方30.5K事故", None, "高架看板無國道前綴"),
    ("B23", "1", "S", 26.0, False, "國1西向5K 事故", None, "方向與國道不符"),
    ("B24", "1", "N", 50.0, False, "台62 壅塞", None, "非國道"),
    ("B25", "3", "S", 1.0, False, "國3甲 2K 事故", None, "國3甲"),
    ("B26", "1", "S", 10.0, False, "15-24K 多處壅塞", None, "範圍＋多處壅塞"),
    ("B27", "1", "S", 10.0, False, "國1南向 15至24K 車多", None, "範圍 至"),
    ("B28", "1", "S", 10.0, False, "國1南向 15~18 壅塞", None, "範圍無 K、接壅塞"),
    ("B29", "1", "S", 10.0, False, "前方 3km 壅塞", None, "km 單位不算里程"),
    ("B30", "1", "N", 30.0, False, "雙向 20K 施工 封閉", None, "雙向"),
    ("B31", "1", "N", 30.0, False, "北上 25K 管制", None, "方向字 上"),
    ("B32", "1", "N", 30.0, False, "國1北向24-27K壅塞", None, "範圍遞增但北向"),
    ("B33", "1", "N", 30.0, False, "注意壅塞 保持車距", None, "注意壅塞 排除"),
    ("B34", "1", "N", 30.0, False, "行經施工路段 請減速", None, "行經施工路段 排除"),
    ("B35", "1", "N", 30.0, False, "台北出口 回堵", None, "出口 + 回堵"),
    ("B36", "1", "N", 30.0, False, "三重北入 車多", None, "地名+方向+入"),
    ("B37", "5", "S", 12.8, False, "國5南向15-17.5K壅塞 車速20以下", None, "國5"),
    ("B38", "2", "E", 9.0, False, "國2東向11K 故障車 佔用路肩", None, "國2"),
    ("B39", "1", "S", 37.5, False, "國1南向39-41K 強風 減速慢行", None, "E8 原文"),
    ("B40", "1", "N", 98.0, False, "請勿疲勞駕駛", None, "宣導"),
    ("B41", "1", "N", 98.0, False, "濃霧 開啟霧燈", None, "天候 無里程"),
    ("B42", "1", "N", 98.0, False, "國1北向96K 演練", None, "演練"),
    ("B43", "1", "N", 98.0, False, "國1北向96K 搶修", None, "搶修"),
    ("B44", "1", "N", 98.0, False, "國1北向96K(圖)事故", None, "(圖) 正規化"),
    ("B45", "1", "N", 98.0, False, "國１北向９６Ｋ事故", None, "全形 NFKC"),
]

PARSE_MILE_INPUTS: list[str | None] = [
    "110K+400", "0K+000", "374K+300", "31K+200", " 12K+5", "12K+050", "31.2K", "110K", "K+400", "", None,
    "54K+200", "1K+999",
]

NEAR_PLACES_EXTRA: list[dict] = [
    {"table": {"五股轉接道": 33.0, "汐止": 10.5, "五股": 33.3, "高架起點": 12.0}, "km_from": 33.0, "km_to": 33.0},
    {"table": {"五股轉接道": 33.0, "汐止": 10.5, "五股": 33.3, "高架起點": 12.0}, "km_from": 12.0, "km_to": 33.0},
    {"table": {"高架A": 1.0}, "km_from": 1.0, "km_to": 2.0},
    {"table": {}, "km_from": 1.0, "km_to": 2.0},
]


def boundary_inputs() -> list[dict]:
    out = []
    for bid, road, d, km, elev, text, typ, note in BOUNDARY:
        out.append({
            "id": f"HAND:{bid}", "text": text, "type": typ, "note": note,
            "board": make_board(f"hand-{bid}", road, d, km, elev),
        })
    return out


# ---------- 判讀期望 ----------

def run_text_group(legacy: ModuleType, items: list[dict], places: dict[str, dict[str, float]]) -> dict:
    cases, msgs = [], []
    for it in items:
        text = legacy.norm_text(it["text"])
        cat = legacy.classify(text, it["type"])
        where_all = legacy.interpret(text, it["board"], places)
        cases.append({
            "id": it["id"], "raw": it["text"], "text": text, "type": it["type"],
            "board": {k: it["board"][k] for k in ("road", "dir", "km", "elevated")},
            **({"kind": it["kind"]} if "kind" in it else {}),
            **({"note": it["note"]} if "note" in it else {}),
            "classify": cat,
            "interpret": where_all,
        })
        msg = {"board": it["board"], "text": text, "category": cat}
        if cat in LEGACY_CATS:
            msg["where"] = where_all
        msgs.append(msg)
    events = legacy.build_events(msgs)
    near = []
    for ev in events:
        table = places.get(ev["road"], {})
        near.append({
            "road": ev["road"], "km_from": ev["km_from"], "km_to": ev["km_to"],
            "result": legacy.near_places(table, ev["km_from"], ev["km_to"]),
        })
    return {"cases": cases, "build_events": events, "near_places": near}


# ---------- 幾何（合成折線＋情境座標） ----------

# 國道 → (起點 lat, lon, 基準方位角°)；只求在台灣範圍內、形狀有彎曲，非真實線形
GEO_START = {"1": (25.13, 121.74, 205.0), "2": (25.08, 121.23, 110.0), "3": (25.18, 121.69, 200.0),
             "5": (25.05, 121.62, 140.0)}
KY = 110540.0


def _kx(lat: float) -> float:
    return 111320.0 * math.cos(math.radians(lat))


def centerline(road: str, max_km: float) -> list[tuple[float, float, float]]:
    """每 0.5 km 一點的中心線 (km, lat, lon)；方位角隨里程正弦擺動。"""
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
    """中心線上里程 km 的座標，向行進方向右側偏移 offset_m 公尺。"""
    for a, b in zip(cl, cl[1:], strict=False):
        if a[0] <= km <= b[0]:
            t = 0.0 if b[0] == a[0] else (km - a[0]) / (b[0] - a[0])
            lat, lon = a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])
            dx, dy = (b[2] - a[2]) * _kx(lat), (b[1] - a[1]) * KY
            n = math.hypot(dx, dy) or 1.0
            rx, ry = dy / n, -dx / n  # 右側法向量
            return lat + ry * offset_m / KY, lon + rx * offset_m / _kx(lat)
    raise ValueError(f"km {km} 超出中心線")


def anchors(cl, kms: list[float], offset_m: float) -> list[list[float]]:
    return [[round(k, 3), *at_km(cl, k, offset_m)] for k in kms]


def build_geometry(legacy: ModuleType) -> dict:
    hw = read_json(FIXTURES / "hw.json")["data"]
    scn = read_json(FIXTURES / "scenarios.json")["data"]
    lines: list[dict] = []
    cls = {}
    for road, info in hw.items():
        max_km = float(info["max"])
        cl = centerline(road, max_km)
        cls[road] = cl
        inc, dec = legacy.INC_DIR[road], legacy.DEC_DIR[road]
        if road == "2":
            kms = [float(k) for _, k in info["ic"]]  # 國 2 只用交流道里程：含 > 5 km 間隔（不內插分支）
        else:
            kms = sorted({round(k * 2.0, 3) for k in range(int(max_km // 2) + 1)} | {max_km})
        lines.append({"road": road, "elevated": False, "dir": inc, "pts": anchors(cl, kms, 15.0)})
        lines.append({"road": road, "elevated": False, "dir": dec, "pts": anchors(cl, kms, -15.0)})
        if road == "1":  # 汐五／五楊高架（與平面共用里程）
            ekms = [round(11.7 + i * 1.5, 3) for i in range(int((69.3 - 11.7) / 1.5) + 1)] + [69.3]
            lines.append({"road": "1", "elevated": True, "dir": "S", "pts": anchors(cl, ekms, 45.0)})
            lines.append({"road": "1", "elevated": True, "dir": "N", "pts": anchors(cl, ekms, -45.0)})

    # 查詢點：情境 A–I（SCN.pos 於行進方向那條線外側 10 m）、方向判定的第二次定位、離道、重疊段、範圍外
    points: list[dict] = []
    for key, s in scn.items():
        road, d = str(s["hw"]), ZH_DIR[s["dir"][0]]
        side = 15.0 if d == legacy.INC_DIR[road] else -15.0
        sign = 1 if d == legacy.INC_DIR[road] else -1
        for label, km, off in (("fix1", s["pos"], 10.0), ("fix2", s["pos"] + sign * 0.15, 10.0),
                               ("fix2_short", s["pos"] + sign * 0.05, 10.0), ("off200", s["pos"], 200.0)):
            lat, lon = at_km(cls[road], km, side + (off if side > 0 else -off))
            points.append({"id": f"SCN:{key}:{label}", "scenario": key, "lat": lat, "lon": lon})
    extra = [
        ("OVERLAP:1:30.0", "1", 30.0, 0.0), ("OVERLAP:1:38.0", "1", 38.0, 30.0), ("SURFACE:1:100", "1", 100.0, 0.0),
        ("GAP:2:15.0", "2", 15.0, 15.0), ("NEAR:2:10.0", "2", 10.0, 15.0), ("OFF:3:43.0:1000", "3", 43.0, 1000.0),
        ("END:5:54.2", "5", 54.2, 15.0), ("START:3:0", "3", 0.0, -15.0),
    ]
    for pid, road, km, off in extra:
        lat, lon = at_km(cls[road], km, off)
        points.append({"id": pid, "lat": lat, "lon": lon})
    points.append({"id": "FAR:taipei101", "lat": 25.0340, "lon": 121.5645})

    cases = []
    for p in points:
        located = legacy.locate(lines, p["lat"], p["lon"])
        best_road = located[0]["road"] if located else None
        proj = [
            {"line": i, "result": list(legacy.project(ln, p["lat"], p["lon"]))}
            for i, ln in enumerate(lines) if ln["road"] == best_road
        ]
        cases.append({
            **p,
            "locate": [{**r, "_levels": sorted(r["_levels"])} for r in located],
            "locate_road_filter": {
                rd: [{**r, "_levels": sorted(r["_levels"])} for r in legacy.locate(lines, p["lat"], p["lon"], rd)]
                for rd in ("1", "3")
            },
            "project": proj,
        })
    return {"lines": lines, "cases": cases}


# ---------- 主程式 ----------

def main() -> int:
    try:
        legacy, legacy_sha = load_legacy()
    except SystemExit as exc:
        print(exc, file=sys.stderr)
        return 2

    fx_items, fx_places = fixture_inputs()
    tdx_items, tdx_places, tdx_meta = tdx_inputs(legacy)
    hand_items = boundary_inputs()

    fixture_sha = {n: sha256_of(FIXTURES / f"{n}.json") for n in ("hw", "events", "boards", "scenario_boards")}
    inputs_meta = {
        "legacy": {"file": "freeway_cms.py", "sha256": legacy_sha, "path_env": "LEGACY_FREEWAY_CMS_PATH"},
        "fixture": {"dir": "fixtures/prototype-v3", "files": fixture_sha},
        "tdx_samples": tdx_meta,
        "regenerate": "T001 真實樣本取得後（tdx_samples.provisional=true 時）須重跑本產生器並提交",
        "generator": "backend/tests/differential/gen_legacy_expected.py",
    }

    backend_out = {
        "_inputs": inputs_meta,
        "parse_mile": [{"input": s, "result": legacy.parse_mile(s)} for s in PARSE_MILE_INPUTS],
        "groups": {
            "fixture": {"places_source": "fixtures/prototype-v3/hw.json",
                        **run_text_group(legacy, fx_items, fx_places)},
            "tdx_samples": {"places_source": f"{tdx_meta['dir']}/section.json",
                            **run_text_group(legacy, tdx_items, tdx_places)},
            "boundary": {"places_source": "fixtures/prototype-v3/hw.json",
                         **run_text_group(legacy, hand_items, fx_places)},
        },
        "near_places_extra": [{**c, "result": legacy.near_places(c["table"], c["km_from"], c["km_to"])}
                              for c in NEAR_PLACES_EXTRA],
    }
    geometry_out = {
        "_inputs": {
            **{k: inputs_meta[k] for k in ("legacy", "generator")},
            "fixture": {"dir": "fixtures/prototype-v3", "files": {n: sha256_of(FIXTURES / f"{n}.json")
                                                                  for n in ("hw", "scenarios")}},
            "note": "Prototype 無座標：折線與查詢點由產生器以固定公式合成（非真實線形）；"
                    "情境里程取自 SCN.pos。project 回傳 [offset_m, km, bearing]；locate 的 _levels 已排序為陣列",
        },
        **build_geometry(legacy),
    }

    OUT_BACKEND.write_text(json.dumps(backend_out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    OUT_GEOMETRY.parent.mkdir(parents=True, exist_ok=True)
    OUT_GEOMETRY.write_text(json.dumps(geometry_out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"寫入 {OUT_BACKEND.relative_to(REPO)}")
    print(f"寫入 {OUT_GEOMETRY.relative_to(REPO)}")
    print(f"TDX 樣本來源：{tdx_meta['dir']}（provisional={tdx_meta['provisional']}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
