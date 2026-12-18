"""003 T005：FakeTdxTransport（預設 fixtures/prototype-v7）→ API 端到端（research R-9）。

v7 與 v3 的差異只有 EV E18（國 5 南向 26K 障礙「散落物」，來源看板南向 23.8K）與情境 J、K。本檔使用獨立的 v7
FIX／EV／SCN 常數與 client，不動 test_fixture_end_to_end.py（模組層級綁 v3）。E18 原文不在 legacy differential
（legacy_expected.json，綁 v3）涵蓋內，由本檔承擔其判讀與合併驗證。已裁決的差異沿用 001／002：
- D-8：E10 依原文判為 39.0–41.0。
- D-1（002 R-03、R-07）：E14＋E15 合併為一張兩段壅塞卡（15–17.5K、26–29.5K，坪林–頭城），件數壅塞 1。
- D-2（001 D-6）：已通過只列五類訊息（不列宣導與旅行時間），情境 J、K 已通過則數依此計算。
- 009 CR-03：E11 原文「內側車道施工」的 summary 為「內側車道」
  （不再改寫成 Prototype 的「內側車道封閉」），見 SUM_OVERRIDE。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.infrastructure.fake_tdx import FIXTURE_DIR, FakeTdxTransport
from app.main import create_app

REPO = Path(__file__).resolve().parents[3]
FIX7 = REPO / "fixtures" / "prototype-v7"
EV7_RAW = json.loads((FIX7 / "events.json").read_text(encoding="utf-8"))["data"]
SCN7 = json.loads((FIX7 / "scenarios.json").read_text(encoding="utf-8"))["data"]

CAT = {"事故": "accident", "障礙": "obstacle", "壅塞": "congestion", "施工封閉管制": "work", "天候": "weather"}
DIR = {"北向": "N", "南向": "S", "東向": "E", "西向": "W"}
LAYER = {"平面": "surface", "高架": "elevated", None: None}
# 009 CR-03（R-08）：E11 原文「內側車道施工」不再改寫為「車道封閉」（fixture 由 Prototype 產生，不手改）
SUM_OVERRIDE = {"E11": "內側車道"}
KM_OVERRIDE = {"E10": (39.0, 41.0)}  # 001 D-8


def _merge_d1(evs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """D-1（002 CR-03）：E14＋E15 → 一筆（其餘不變）。"""
    by_id = {e["id"]: e for e in evs}
    e14, e15 = by_id["E14"], by_id["E15"]
    merged = {**e15, "id": "E14+E15", "m": [e14["m"][0], e15["m"][-1]], "loc": [e14["loc"][0], e15["loc"][0]],
              "src": [*e14["src"], *e15["src"]]}
    return [merged if e["id"] == "E14" else e for e in evs if e["id"] != "E15"]


EV7 = _merge_d1(EV7_RAW)


def make_client(include_late: bool = False) -> TestClient:
    # 不傳 fixture_dir：驗證 FakeTdxTransport 預設即為 v7
    return TestClient(create_app(Settings(app_env="test", tdx_mode="fixture"),
                                 transport=FakeTdxTransport(include_late=include_late), prewarm=False,
                                 configure_logs=False))


@pytest.fixture(scope="module")
def statuses() -> dict[str, dict[str, Any]]:
    with make_client(include_late=True) as c:
        return {h: c.get(f"/api/v1/highways/{h}/status").json() for h in ("1", "2", "3", "5")}


@pytest.fixture(scope="module")
def default_client():
    with make_client() as c:
        yield c


def find_event(statuses, ev: dict[str, Any]) -> dict[str, Any]:
    kf, kt = KM_OVERRIDE.get(ev["id"], (float(ev["m"][0]), float(ev["m"][-1])))
    cands = [e for e in statuses[str(ev["hw"])]["events"]
             if e["category"] == CAT[ev["cat"]] and e["direction"] == DIR[ev["dir"]]
             and e["kmFrom"] == pytest.approx(kf) and e["kmTo"] == pytest.approx(kt)]
    assert len(cands) == 1, f"{ev['id']}：找不到唯一對應事件 {CAT[ev['cat']]} {kf}→{kt}"
    return cands[0]


def test_default_fixture_dir_is_v7() -> None:
    assert FIXTURE_DIR.resolve() == FIX7.resolve()
    assert {"E18"} <= {e["id"] for e in EV7_RAW}
    assert {"J", "K"} <= set(SCN7)


@pytest.mark.parametrize("ev", EV7, ids=[e["id"] for e in EV7])
def test_event_matches_prototype_v7(statuses, ev: dict[str, Any]) -> None:
    e = find_event(statuses, ev)
    assert e["highway"] == str(ev["hw"])
    assert e["level"] == LAYER[ev.get("layer")]
    loc = ev["loc"]
    assert (e["nearFrom"], e["nearTo"]) == (loc[0], loc[1] if len(loc) > 1 else None)
    assert len(e["sources"]) == len(ev["src"])  # 面數
    assert sorted(s["text"] for s in e["sources"]) == sorted(t for _, t in ev["src"])
    assert e["summary"] == SUM_OVERRIDE.get(ev["id"], ev["sum"])


def test_e18_obstacle_judged_and_not_merged(statuses) -> None:
    """E18：國5南向26K 散落物（來源看板南向 23.8K）→ 單點障礙、頭城，不與 E14＋E15 壅塞卡合併。"""
    (e,) = [x for x in statuses["5"]["events"] if x["category"] == "obstacle" and x["direction"] == "S"]
    assert (e["highway"], e["kmFrom"], e["kmTo"], e["level"]) == ("5", 26.0, 26.0, None)
    assert (e["nearFrom"], e["nearTo"]) == ("頭城", None)
    assert e["summary"] == "散落物"
    assert [(s["boardKm"], s["text"]) for s in e["sources"]] == [(23.8, "國5南向26K 散落物 注意")]
    msgs = [m for m in statuses["5"]["messages"] if m["text"] == "國5南向26K 散落物 注意"]
    assert len(msgs) == 1 and msgs[0]["eventId"] == e["id"] and msgs[0]["category"] == "obstacle"


def test_e14_e15_merged_two_segment_card_d1(statuses) -> None:
    """D-1：E14＋E15 合併為一張兩段壅塞卡，國 5 南向壅塞 1 件；段間 17.5–26K 不屬事件。"""
    jams = [x for x in statuses["5"]["events"] if x["category"] == "congestion" and x["direction"] == "S"]
    assert len(jams) == 1
    (e,) = jams
    assert [(g["kmFrom"], g["kmTo"], g["nearFrom"]) for g in e["segments"]] == [(15.0, 17.5, "坪林"),
                                                                              (26.0, 29.5, "頭城")]
    assert len(e["sources"]) == 2


def test_no_extra_events_v7(statuses) -> None:
    for h in ("1", "2", "3", "5"):
        assert len(statuses[h]["events"]) == sum(1 for ev in EV7 if str(ev["hw"]) == h)


def passed_candidates(status: dict[str, Any], scn: dict[str, Any]) -> list[dict[str, Any]]:
    """情境位置 −3–0 km（行進方向後方）的同向訊息。"""
    pos, d = float(scn["pos"]), DIR[scn["dir"]]
    inc = d in ("S", "E")
    lo, hi = (pos - 3, pos) if inc else (pos, pos + 3)
    return [m for m in status["messages"] if m["direction"] in (d, None) and lo <= m["km"] <= hi]


@pytest.mark.parametrize(("scn", "hw", "count"), [("J", "1", 2), ("K", "2", 1)])
def test_scenarios_j_k_header_and_passed_count_d2(default_client, scn: str, hw: str, count: int) -> None:
    """情境 J（國 1 北向 106.4K）已通過 2 則、K（國 2 東向 9.2K）已通過 1 則：皆為事件來源原文（D-2：無宣導）。"""
    r = default_client.get(f"/api/v1/highways/{hw}/status", headers={"X-Fixture-Scenario": scn})
    assert r.status_code == 200
    got = passed_candidates(r.json(), SCN7[scn])
    assert sorted(m["text"] for m in got) == sorted(p["t"] for p in SCN7[scn]["passed"])
    assert len(got) == count
    assert all(m["eventId"] is not None for m in got)
    assert default_client.app.state.services.datasets.normalize_scenario(scn) == scn
