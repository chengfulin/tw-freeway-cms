"""008：agent 群組 conditions、places 與現行 tw-freeway-cms skill 的差分測試（SC-001、SC-002、SC-006；research R-11、
R-12）。

比對在 application＋schema 層進行（不經 HTTP）：conditions 的後端側為 resolve_conditions → select_conditions →
conditions_body（與路由同一個 body 產生函式），skill 側為 resolve_query → select；雙方吃同一批（看板、原文、Type），
各自呼叫自己的 make_message。places 的後端側為 resolve_places_query → lookup_places → places_body，skill 側為
cmd_places（load_static 換成同一份交流道表）。輸入與 skill 的載入見 gen_skill_expected.py。

| 測試 | 需要 | 缺少時 |
|---|---|---|
| test_hist_conditions_match_skill（SC-001） | skill 路徑＋.tdx-history 的 2026-12-14 資料 | skip |
| test_hist_names_match_skill（SC-001 名稱換算與錯誤） | skill 路徑＋歷史資料的交流道表 | skip |
| test_hist_response_size（SC-002） | 歷史資料 | skip |
| test_hist_places_match_skill（SC-006） | skill 路徑＋歷史資料的交流道表 | skip |
| test_fixture_matches_committed_skill_expected | 提交的 skill_expected.json | **缺檔即失敗** |
| test_fixture_places_match_committed_skill_expected | 提交的 skill_expected.json | **缺檔即失敗** |
| test_live_fixture_matches_skill | TW_FREEWAY_CMS_SKILL_PATH | skip |
"""

from __future__ import annotations

import json
import math
import time
from collections import defaultdict
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from app.application.conditions_service import ConditionsResult, query_near
from app.application.places_service import lookup_places
from app.domain.conditions import SnapshotConditions, segment_events, select_conditions
from app.domain.places import highway_range
from app.domain.query import ConditionsArgs, PlacesArgs, QueryError, resolve_conditions, resolve_places_query
from app.infrastructure.tdx_adapters import TAIPEI, parse_cms_live
from app.transport.agent.schemas import conditions_body, places_body
from tests.differential.gen_skill_expected import (
    EXPECTED_PATH,
    SKILL_COMMIT,
    SKILL_ENV,
    Messages,
    fixture_inputs,
    generate,
    load_skill,
    places_queries,
    segment_queries,
    skill_conditions,
    skill_path,
    skill_places,
    skill_query,
    static_from_tdx,
)

HIST_DIR = Path(__file__).resolve().parents[2] / ".tdx-history"
HIST_DATE = "2026-12-14"
HIST_STATIC = HIST_DIR / f"static-{HIST_DATE}.json"
HIST_LIVE = HIST_DIR / f"cmslive-{HIST_DATE}.jsonl"
HIST_SNAPSHOTS = 720
SC002_P95, SC002_MAX = 1500, 3000
FALLBACK_TIME = datetime(2026, 12, 14, tzinfo=TAIPEI)  # 快照沒有資料時間時（不影響比對；只影響字元數的常數部分）


# ---------- 共用 ----------

def args_of(q: dict[str, str]) -> ConditionsArgs:
    return ConditionsArgs(highway=q.get("highway"), from_=q.get("from"), to=q.get("to"), at=q.get("at"),
                          radius_km=q.get("radiusKm"), direction=q.get("direction"))


def backend_body(snapshot: SnapshotConditions, places: dict[str, dict[str, float]], q: dict[str, str],
                 data_time: datetime) -> dict[str, Any]:
    """後端：resolve_conditions → select_conditions → conditions_body（stale 屬 US4，不比對）。"""
    rq = resolve_conditions(args_of(q), places)
    events, messages = select_conditions(snapshot, rq)
    return conditions_body(ConditionsResult(query=rq, near=query_near(places, rq), data_time=data_time, stale=False,
                                            events=tuple(events), messages=tuple(messages)))


def comparable(body: dict[str, Any]) -> dict[str, Any]:
    return {k: body[k] for k in ("query", "events", "messages")}


def first_diff(a: list[Any], b: list[Any]) -> str:
    for i, (x, y) in enumerate(zip(a, b, strict=False)):
        if x != y:
            return f"第 {i} 筆\n  後端：{x}\n  skill：{y}"
    return f"筆數不同：後端 {len(a)}、skill {len(b)}"


def p95(values: list[int]) -> int:
    """最近秩法（nearest-rank）的 95 百分位。"""
    s = sorted(values)
    return s[max(0, math.ceil(0.95 * len(s)) - 1)]


def backend_places(places: dict[str, dict[str, float]], q: dict[str, str]) -> list[dict[str, Any]]:
    """後端：resolve_places_query → lookup_places → places_body 的 places。"""
    query = resolve_places_query(PlacesArgs(highway=q.get("highway"), name=q.get("name"), km=q.get("km")), places)
    return places_body(lookup_places(places, query))["places"]


# ---------- 歷史資料（HIST）----------

def hist_snapshots() -> Iterator[tuple[str, list[dict[str, Any]]]]:
    """依 InfoTime 分組（同 tools/tdx_history._snapshots），依時間順序。"""
    snaps: dict[str, list[dict[str, Any]]] = defaultdict(list)
    with HIST_LIVE.open(encoding="utf-8-sig") as fh:
        for line in fh:
            if line.strip():
                rec = json.loads(line)
                snaps[rec.get("InfoTime") or rec.get("DataCollectTime") or ""].append(rec)
    yield from sorted(snaps.items())


@pytest.fixture(scope="module")
def hist_static():
    if not (HIST_STATIC.is_file() and HIST_LIVE.is_file()):
        pytest.skip(f"缺歷史資料 {HIST_STATIC.name}、{HIST_LIVE.name}（於 backend/ 執行 "
                    f"`uv run python tools/tdx_history.py fetch {HIST_DATE}`，需 TDX 金鑰）")
    raw = json.loads(HIST_STATIC.read_text(encoding="utf-8"))
    return static_from_tdx(raw["cms_static"], raw["section"], raw["vd_static"])


@pytest.fixture(scope="module")
def skill() -> ModuleType:
    scripts = skill_path()
    if scripts is None:
        pytest.skip(f"未設 {SKILL_ENV}（指向 chengfulin/skills {SKILL_COMMIT} 的 skills/tw-freeway-cms/scripts/）")
    return load_skill(scripts)


class _MemoBuildEvents:
    """skill 的 build_events 是純函式；以輸入串列身分記憶，同一快照、同一國道的各查詢只算一次（research R-11）。"""

    def __init__(self, orig: Any) -> None:
        self.orig, self.key, self.value = orig, None, None
        self.calls = 0

    def __call__(self, msgs: list[Any]) -> Any:
        if self.key is not msgs:
            self.key, self.value = msgs, self.orig(msgs)
            self.calls += 1
        return self.value


def test_hist_conditions_match_skill(hist_static, skill, monkeypatch) -> None:
    """SC-001：HIST 全部 720 個快照 × 四條國道每 20 公里一段（雙向與兩個單向），query、events、messages 以有順序的
    清單比對，差異 0。

    速度：skill 側依看板國道分組後再呼叫 select，並記憶每快照、每國道的 build_events。分組不改變結果：skill 的
    select 只取 board.road＝查詢國道的訊息，事件候選須判讀國道＝看板國道、合併鍵含國道，故同國道訊息的相對順序
    與事件產生順序皆不變。"""
    memo = _MemoBuildEvents(skill.build_events)
    monkeypatch.setattr(skill, "build_events", memo)
    static = hist_static
    queries = segment_queries(static.places)
    msgs = Messages(static, skill)
    started = time.perf_counter()
    n_snap = n_query = 0
    diffs: list[str] = []
    for info_time, recs in hist_snapshots():
        live = parse_cms_live({"CMSLives": recs}, static.boards)
        ours, theirs = msgs.of(live.records)
        snapshot = segment_events(ours, static.places)
        by_road: dict[str, list[Any]] = defaultdict(list)
        for m in theirs:
            by_road[m.board.road].append(m)
        for q in queries:
            got = comparable(backend_body(snapshot, static.places, q, live.data_time or FALLBACK_TIME))
            want = skill_conditions(skill, by_road[q["highway"]], q, static.places)
            n_query += 1
            for key in ("query", "events", "messages"):
                if got[key] != want[key] and len(diffs) < 20:
                    a, b = (got[key], want[key]) if key != "query" else ([got[key]], [want[key]])
                    diffs.append(f"{info_time} {q} {key}：{first_diff(a, b)}")
        n_snap += 1
    elapsed = time.perf_counter() - started
    print(f"\nSC-001：{n_snap} 個快照、{n_query} 次查詢（每快照 {len(queries)}）、差異 {len(diffs)}"
          f"{'+' if len(diffs) >= 20 else ''}、{elapsed:.1f} 秒")
    assert n_snap == HIST_SNAPSHOTS
    assert not diffs, "\n".join(diffs)


def name_queries(places: dict[str, dict[str, float]]) -> list[tuple[str, dict[str, str]]]:
    """research R-11 名稱換算的查詢集合 → [(種類, 查詢)]；全數列舉，不取樣（四條國道共約三萬筆，數秒內跑完）。

    - 單點：每個地點名稱 × 省略／指定國道 × 起迄同名、at。
    - 兩個名稱：同一國道內兩個不同名稱的所有有序配對（正反向都在內）× 省略／指定國道，驗證方向推定。
    - 名稱＋里程：每個名稱配上同國道表中下一個地點（循環）的里程，名稱在起點、在迄點兩種 × 省略／指定國道；
      里程取自地點表，必在國道範圍內。
    - 錯誤（候選內容的比對）：每個名稱指定其他三條國道查 at（查無或其他國道的包含者）；每個名稱的第一個字指定
      所屬國道查 at（多為歧義）；跨國道兩個名稱、省略國道——國道 A 的第 i 個名稱配國道 B 的第 i mod |B| 個名稱，
      涵蓋所有有序的國道組合（國道推定失敗或多條國道都有）；每條國道各查一次完全超出終點的起迄、終點外的 at，
      以及不屬於該國道的方向。部分超出者後端截到端點（DEC-5），不在此比對。"""
    out: list[tuple[str, dict[str, str]]] = []
    for hw, table in places.items():
        names = list(table)
        _, max_km = highway_range(places, hw)
        beyond, further = str(round(max_km + 10, 1)), str(round(max_km + 20, 1))
        out += [("錯誤", {"highway": hw, "from": beyond, "to": further}), ("錯誤", {"highway": hw, "at": beyond}),
                ("錯誤", {"highway": hw, "at": names[0], "direction": "N" if hw == "2" else "W"})]
        for i, name in enumerate(names):
            km = format(table[names[(i + 1) % len(names)]], "g")
            for given in ({}, {"highway": hw}):
                out += [("單點", {**given, "from": name, "to": name}), ("單點", {**given, "at": name}),
                        ("名稱＋里程", {**given, "from": name, "to": km}),
                        ("名稱＋里程", {**given, "from": km, "to": name})]
                out += [("兩個名稱", {**given, "from": name, "to": other}) for other in names if other != name]
            out += [("錯誤", {"highway": other, "at": name}) for other in places if other != hw]
            out.append(("錯誤", {"highway": hw, "at": name[:1]}))
            for other_hw, other_table in places.items():
                if other_hw != hw:
                    other_names = list(other_table)
                    out.append(("錯誤", {"from": name, "to": other_names[i % len(other_names)]}))
    return out


# skill 的錯誤種類 → 後端 code（skill 把方向錯誤分成 invalid_direction，後端歸在 INVALID_ARGUMENT）
SKILL_ERROR_CODES = {"road_required": "HIGHWAY_REQUIRED", "place_not_found": "PLACE_NOT_FOUND",
                     "place_ambiguous": "PLACE_AMBIGUOUS", "km_out_of_range": "KM_OUT_OF_RANGE",
                     "invalid_argument": "INVALID_ARGUMENT", "invalid_direction": "INVALID_ARGUMENT"}


def skill_error(e: Any) -> tuple[str, Any]:
    """skill 的 QueryError → (後端 code, 候選內容)。

    place_not_found 有兩種：國道推定失敗時 skill 給 {名稱: [所在國道]}，後端給 places[{name, foundOn}]；指定國道
    查無時 skill 給 found_on_other_roads＝{國道: [候選]}，與後端 foundOn 同形。"""
    code, extra = SKILL_ERROR_CODES.get(e.code, e.code), e.extra
    if e.code == "place_not_found":
        return code, ({"roads": extra["candidates"]} if "candidates" in extra
                      else {"foundOn": extra["found_on_other_roads"]})
    if e.code in ("road_required", "place_ambiguous"):
        return code, extra.get("candidates", {})
    if e.code == "km_out_of_range":
        return code, list(extra["range"])
    return code, None


def backend_error(e: QueryError, q: dict[str, str]) -> tuple[str, Any]:
    """後端的 QueryError → 與 skill_error 同形的 (code, 候選內容)。

    省略國道時的 PLACE_NOT_FOUND 來自國道推定（步驟 3c），轉成 {名稱: [所在國道]}；指定國道時來自名稱換算（5b），
    取該名稱的 foundOn。"""
    d = e.details
    if e.code == "PLACE_NOT_FOUND":
        if "highway" not in q:
            return e.code, {"roads": {p["name"]: list(p["foundOn"]) for p in d["places"]}}
        (place,) = d["places"]
        return e.code, {"foundOn": place["foundOn"]}
    if e.code in ("HIGHWAY_REQUIRED", "PLACE_AMBIGUOUS"):
        return e.code, d["candidates"]
    if e.code == "KM_OUT_OF_RANGE":
        return e.code, d["range"]
    return e.code, None


def test_hist_names_match_skill(hist_static, skill) -> None:
    """SC-001 名稱換算：HIST 交流道表的名稱查詢（name_queries：單點、兩個名稱、名稱＋里程、錯誤），後端
    resolve_conditions 與 skill resolve_query 的結果一致，差異 0。

    兩邊都成功時比對（國道、方向、lo、hi）；at 的範圍在國道端點外時後端截斷、skill 不截（DEC-5），比對前把 skill 的
    lo、hi 截到國道範圍。兩邊都回錯誤時比對錯誤種類與候選內容（skill_error、backend_error 轉成同形）。一邊成功、
    一邊錯誤即為差異。"""
    places = hist_static.places
    queries = name_queries(places)
    kinds: dict[str, int] = defaultdict(int)
    outcomes: dict[str, int] = defaultdict(int)
    diffs: list[str] = []
    for kind, q in queries:
        kinds[kind] += 1
        try:
            road, directions, lo, hi = skill_query(skill, q, places)
            min_km, max_km = highway_range(places, road)
            want: tuple[Any, ...] = ("ok", road, tuple(directions), max(lo, min_km), min(hi, max_km))
        except skill.QueryError as e:
            want = ("error", *skill_error(e))
        try:
            rq = resolve_conditions(args_of(q), places)
            got: tuple[Any, ...] = ("ok", rq.highway, rq.directions, rq.lo, rq.hi)
        except QueryError as e:
            got = ("error", *backend_error(e, q))
        outcomes["成功" if got[0] == "ok" else got[1]] += 1
        if got != want:
            diffs.append(f"{kind} {q}：後端 {got}、skill {want}")
    n_names = sum(len(t) for t in places.values())
    print(f"\nSC-001 名稱換算：{n_names} 個名稱、{len(queries)} 次查詢（{dict(kinds)}）、結果 {dict(outcomes)}、"
          f"差異 {len(diffs)}")
    assert all(outcomes[k] > 0 for k in ("成功", "HIGHWAY_REQUIRED", "PLACE_NOT_FOUND", "PLACE_AMBIGUOUS"))
    assert set(kinds) == {"單點", "兩個名稱", "名稱＋里程", "錯誤"}
    assert not diffs, "\n".join(diffs[:20])


def test_hist_response_size(hist_static) -> None:
    """SC-002：HIST 全部快照、每 20 公里一段查雙向，不含多餘空白的 JSON 字元數：各國道 p95 ≤ 1,500、最大 ≤ 3,000。"""
    static = hist_static
    queries = [q for q in segment_queries(static.places) if "direction" not in q]
    sizes: dict[str, list[int]] = defaultdict(list)
    messages = Messages(static, None)
    n_snap = 0
    for _, recs in hist_snapshots():
        live = parse_cms_live({"CMSLives": recs}, static.boards)
        ours, _ = messages.of(live.records)
        snapshot = segment_events(ours, static.places)
        for q in queries:
            body = backend_body(snapshot, static.places, q, live.data_time or FALLBACK_TIME)
            sizes[q["highway"]].append(len(json.dumps(body, ensure_ascii=False, separators=(",", ":"))))
        n_snap += 1
    assert n_snap == HIST_SNAPSHOTS
    print("\nSC-002（雙向、每 20 公里，字元數）：")
    for hw in sorted(sizes):
        print(f"  國 {hw}：{len(sizes[hw])} 筆，p95 {p95(sizes[hw])}，最大 {max(sizes[hw])}")
    for hw, values in sizes.items():
        assert p95(values) <= SC002_P95, (hw, p95(values))
        assert max(values) <= SC002_MAX, (hw, max(values))


def test_hist_places_match_skill(hist_static, skill, monkeypatch) -> None:
    """SC-006：HIST 交流道表，四條國道全部名稱各以「省略國道」與「指定所屬國道」查 name（另加去尾後為空的
    「交流道」），以及每條國道 ceil(min)～floor(max) 每一整數公里查 highway＋km；後端與 skill 的 places 一致，差異 0。

    名稱查詢以排序後的（國道、名稱、里程）比對（skill_places 已排序；後端本身即依國道、里程、名稱排序，也一併
    驗證），里程查詢比對前後兩個交流道（含順序）。

    名稱前後的空白由後端先去掉，skill 的 cmd_places 不會；這是刻意的差異，查詢集合不含這種輸入。"""
    places = hist_static.places
    monkeypatch.setattr(skill, "load_static", lambda: {"places": places})
    queries: list[dict[str, str]] = [{"name": "交流道"}]
    for hw, table in places.items():
        queries += [q for n in table for q in ({"name": n}, {"name": n, "highway": hw})]
    n_name = len(queries)
    for hw in places:
        lo_km, hi_km = highway_range(places, hw)
        queries += [{"highway": hw, "km": str(k)} for k in range(math.ceil(lo_km), math.floor(hi_km) + 1)]
    diffs: list[str] = []
    for q in queries:
        got, want = backend_places(places, q), skill_places(skill, q)
        if got != want:
            diffs.append(f"{q}：後端 {got}、skill {want}")
    print(f"\nSC-006：名稱 {n_name} 次、里程 {len(queries) - n_name} 次，共 {len(queries)} 次查詢、差異 {len(diffs)}")
    assert n_name > 1 and len(queries) > n_name
    assert not diffs, "\n".join(diffs[:20])


# ---------- prototype-v7（提交的期望檔）----------

@pytest.fixture(scope="module")
def fixture_backend() -> tuple[Any, SnapshotConditions, datetime]:
    static, records = fixture_inputs()
    ours, _ = Messages(static, None).of(records)
    return static, segment_events(ours, static.places), FALLBACK_TIME


def test_fixture_matches_committed_skill_expected(fixture_backend) -> None:
    """research R-12：prototype-v7 的後端結果＝提交的 skill_expected.json（skill 產生）。期望檔缺檔即失敗。"""
    assert EXPECTED_PATH.is_file(), (f"缺 {EXPECTED_PATH.name}：以 {SKILL_ENV} 執行 "
                                     "tests/differential/gen_skill_expected.py 產生並提交")
    expected = json.loads(EXPECTED_PATH.read_text(encoding="utf-8"))["conditions"]
    assert expected, "期望檔沒有 conditions 查詢"
    static, snapshot, data_time = fixture_backend
    assert any(e["events"] for e in expected) and any(e["messages"] for e in expected), "期望檔沒有涵蓋事件與訊息"
    for e in expected:
        got = comparable(backend_body(snapshot, static.places, e["args"], data_time))
        assert got == {k: e[k] for k in ("query", "events", "messages")}, e["args"]


def test_fixture_places_match_committed_skill_expected() -> None:
    """SC-006（research R-12）：prototype-v7 的後端 places＝提交的 skill_expected.json（skill 產生）。

    期望檔缺檔即失敗；查詢集合須與 places_queries 相同。"""
    assert EXPECTED_PATH.is_file(), (f"缺 {EXPECTED_PATH.name}：以 {SKILL_ENV} 執行 "
                                     "tests/differential/gen_skill_expected.py 產生並提交")
    expected = json.loads(EXPECTED_PATH.read_text(encoding="utf-8")).get("places")
    assert expected, "期望檔沒有 places 查詢"
    static, _ = fixture_inputs()
    assert {q for e in expected for q in e["args"]} == {"name", "highway", "km"}
    assert any(e["places"] for e in expected) and any(not e["places"] for e in expected)
    assert places_queries(static.places) == [e["args"] for e in expected], "查詢集合已變更，請重產期望檔"
    for e in expected:
        assert backend_places(static.places, e["args"]) == e["places"], e["args"]


def test_live_fixture_matches_skill(skill) -> None:
    """008 SC-001、SC-006：設了 skill 路徑時即時以 prototype-v7 跑 skill，結果等於提交的期望檔（期望檔沒有過期）。"""
    assert EXPECTED_PATH.is_file()
    committed = json.loads(EXPECTED_PATH.read_text(encoding="utf-8"))
    generated = generate(skill)
    assert generated["conditions"] == committed["conditions"]
    assert generated["places"] == committed.get("places")
