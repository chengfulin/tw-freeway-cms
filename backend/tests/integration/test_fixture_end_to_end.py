"""T036：FakeTdxTransport → API 端到端（research R-11）。

Prototype fixture 原文經判讀與合併後，E1–E17、N1 的類別、國道、方向、層別、里程、nearFrom／nearTo、面數、
summary 須與 fixtures/prototype-v3/events.json 相同。已裁決的差異：
- D-8：E10 依原文「國3南向39-41K」判為 39.0–41.0（Prototype 假資料 39.2 不採）。
- D-5 j：E4、E6、E8 為平面（國 1 高架段內、原文未寫層別）。
- D-5 k：kmFrom／kmTo 依行進方向排序（北／西向遞減）。
- 002 CR-03：E14（國5南向15-17.5K）與 E15（26-29.5K）同屬坪林~頭城交流道區間，合併為一筆 15–29.5K（坪林–頭城），
  2 面看板，摘要取範圍較長的 E15。
- 009 CR-03：E11 原文「內側車道施工」的 summary 為「內側車道」
  （不再改寫成 Prototype 的「內側車道封閉」），見 SUM_OVERRIDE。
N1（late，新出現事件）預設不出 fixture；本檔以 include_late=True 的 transport 驗證其判讀。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.infrastructure.fake_tdx import FakeTdxTransport
from app.main import create_app

REPO = Path(__file__).resolve().parents[3]
FIX = REPO / "fixtures" / "prototype-v3"
EV_RAW = json.loads((FIX / "events.json").read_text(encoding="utf-8"))["data"]


def _merge_d17(evs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """002 CR-03：E14＋E15 → 一筆（其餘不變）。"""
    by_id = {e["id"]: e for e in evs}
    e14, e15 = by_id["E14"], by_id["E15"]
    merged = {**e15, "id": "E14+E15", "m": [e14["m"][0], e15["m"][-1]], "loc": [e14["loc"][0], e15["loc"][0]],
              "src": [*e14["src"], *e15["src"]]}
    return [merged if e["id"] == "E14" else e for e in evs if e["id"] != "E15"]


EV = _merge_d17(EV_RAW)
BOARDS = json.loads((FIX / "boards.json").read_text(encoding="utf-8"))["data"]
SCN = json.loads((FIX / "scenarios.json").read_text(encoding="utf-8"))["data"]
HW = json.loads((FIX / "hw.json").read_text(encoding="utf-8"))["data"]

CAT = {"事故": "accident", "障礙": "obstacle", "壅塞": "congestion", "施工封閉管制": "work", "天候": "weather"}
DIR = {"北向": "N", "南向": "S", "東向": "E", "西向": "W"}
LAYER = {"平面": "surface", "高架": "elevated", None: None}
# 009 CR-03（R-08）：E11 原文「內側車道施工」不再改寫為「車道封閉」（fixture 由 Prototype 產生，不手改）
SUM_OVERRIDE = {"E11": "內側車道"}
KM_OVERRIDE = {"E10": (39.0, 41.0)}  # D-8


def make_client(include_late: bool = False) -> TestClient:
    # 003 T084：FakeTdxTransport 預設改 v7，本檔期望值綁 v3，顯式傳入 FIX
    return TestClient(create_app(Settings(app_env="test", tdx_mode="fixture"),
                                 transport=FakeTdxTransport(FIX, include_late=include_late), prewarm=False,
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


@pytest.mark.parametrize("ev", EV, ids=[e["id"] for e in EV])
def test_event_matches_prototype(statuses, ev: dict[str, Any]) -> None:
    e = find_event(statuses, ev)
    assert e["highway"] == str(ev["hw"])
    assert e["level"] == LAYER[ev.get("layer")]
    loc = ev["loc"]
    assert (e["nearFrom"], e["nearTo"]) == (loc[0], loc[1] if len(loc) > 1 else None)
    assert len(e["sources"]) == len(ev["src"])  # 面數（FR-005）
    assert sorted(s["text"] for s in e["sources"]) == sorted(t for _, t in ev["src"])
    assert e["summary"] == SUM_OVERRIDE.get(ev["id"], ev["sum"])


def test_e14_e15_segments(statuses) -> None:
    """002 R-07：E14＋E15 合併卡保留兩段，段間 17.5–26K 不屬事件。"""
    (e,) = [x for x in statuses["5"]["events"] if x["category"] == "congestion" and x["direction"] == "S"]
    got = [(g["kmFrom"], g["kmTo"], g["nearFrom"]) for g in e["segments"]]
    assert got == [(15.0, 17.5, "坪林"), (26.0, 29.5, "頭城")]


def test_no_extra_events(statuses) -> None:
    for h in ("1", "2", "3", "5"):
        assert len(statuses[h]["events"]) == sum(1 for ev in EV if str(ev["hw"]) == h)


def test_late_event_absent_by_default(default_client) -> None:
    events = default_client.get("/api/v1/highways/3/status").json()["events"]
    assert not any(e["kmFrom"] == 32.3 for e in events)
    assert len(events) == sum(1 for ev in EV if ev["hw"] == 3 and not ev.get("late"))


def test_event_sources_listed_as_messages_with_event_id(statuses) -> None:
    for st in statuses.values():
        by_id = {e["id"]: e for e in st["events"]}
        for m in st["messages"]:
            if m["eventId"] is not None:
                assert m["text"] in {s["text"] for s in by_id[m["eventId"]]["sources"]}


def test_other_highway_travel_and_advisory_not_in_messages(statuses) -> None:
    hidden = [b["t"] for b in BOARDS if b["kind"] in ("xhw", "travel", "promo")]
    assert hidden
    for st in statuses.values():
        texts = {m["text"] for m in st["messages"]}
        assert not texts & set(hidden)
    others = [b for b in BOARDS if b["kind"] == "other"]
    for b in others:  # 「其他看板訊息」五類皆列出
        assert b["t"] in {m["text"] for m in statuses[str(b["hw"])]["messages"]}


def passed_candidates(status: dict[str, Any], scn: dict[str, Any]) -> list[dict[str, Any]]:
    """情境位置 −3–0 km（行進方向後方）的同向訊息。"""
    pos, d = float(scn["pos"]), DIR[scn["dir"]]
    inc = d in ("S", "E")
    lo, hi = (pos - 3, pos) if inc else (pos, pos + 3)
    return [m for m in status["messages"] if m["direction"] in (d, None) and lo <= m["km"] <= hi]


def test_scenario_b_advisory_filtered_d6(default_client) -> None:
    """D-6／AC-P7：情境 B 的「注意車距 減速慢行」（宣導）不出 API；非事件來源的已通過候選只剩「注意側風」1 則。
    （情境 B 的 E9 解除屬資料狀態，由 E2E page.route 製造；此處只看情境注入的非事件看板。）"""
    r = default_client.get("/api/v1/highways/3/status", headers={"X-Fixture-Scenario": "B"})
    assert r.status_code == 200
    st = r.json()
    texts = [m["text"] for m in st["messages"]]
    assert "注意車距 減速慢行" not in texts
    non_event = [m for m in passed_candidates(st, SCN["B"]) if m["eventId"] is None]
    assert [m["text"] for m in non_event] == ["注意側風 減速慢行"]
    assert non_event[0]["category"] == "weather"


def test_scenario_a_passed_candidates(default_client) -> None:
    """AC-P13：情境 A 已通過 3 則（E9 兩則來源原文＋「注意側風」）。"""
    st = default_client.get("/api/v1/highways/3/status", headers={"X-Fixture-Scenario": "A"}).json()
    got = sorted(m["text"] for m in passed_candidates(st, SCN["A"]))
    assert got == sorted(p["t"] for p in SCN["A"]["passed"])


def test_scenario_d_e5_second_source_board(default_client) -> None:
    """S4-09：情境 D 的高架南向 32.0K 看板是 E5 的第二面來源（同一事件多面看板）；已通過 2 則。"""
    st = default_client.get("/api/v1/highways/1/status", headers={"X-Fixture-Scenario": "D"}).json()
    e5 = [e for e in st["events"] if e["category"] == "accident" and e["direction"] == "S"
          and e["kmFrom"] == pytest.approx(30.5)]
    assert len(e5) == 1
    assert [(s["boardLevel"], s["boardKm"]) for s in sorted(e5[0]["sources"], key=lambda s: s["boardKm"])] == [
        ("elevated", 28.0), ("elevated", 32.0)]
    got = sorted((m["km"], m["level"], m["text"]) for m in passed_candidates(st, SCN["D"]))
    assert got == [(32.0, "elevated", "汐五高架南向30.5K事故 佔用外側車道"),
                   (33.9, None, "國1南向35.2K 散落物 注意")]
    assert all(m["eventId"] is not None for m in passed_candidates(st, SCN["D"]))


def test_without_scenario_e5_has_single_source(default_client) -> None:
    """無情境請求不含情境 D 看板：E5 仍只 1 面來源（28.0K 高架）。"""
    st = default_client.get("/api/v1/highways/1/status").json()
    e5 = [e for e in st["events"] if e["category"] == "accident" and e["kmFrom"] == pytest.approx(30.5)]
    assert [s["boardKm"] for s in e5[0]["sources"]] == [28.0]
    assert 32.0 not in {m["km"] for m in st["messages"] if m["direction"] == "S"}


def test_without_scenario_route_messages_exclude_scenario_boards(default_client) -> None:
    """S3-10：國 3 木柵→安坑（南向）的訊息不含情境看板。"""
    ic = dict((n, float(k)) for n, k in HW["3"]["ic"])
    lo, hi = ic["木柵"], ic["安坑"]
    st = default_client.get("/api/v1/highways/3/status").json()
    texts = {m["text"] for m in st["messages"] if m["direction"] in ("S", None) and lo <= m["km"] <= hi}
    assert "注意側風 減速慢行" not in texts
    assert "注意車距 減速慢行" not in texts
