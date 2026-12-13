"""T028：TDX adapter 契約測試（research R-2）。

以 backend/tests/fixtures/tdx_samples/*.json（T001 真實 TDX 樣本，tools/tdx_smoke.py 截取）驗證四個 adapter。
另以 respx 驗證 TdxClient 的 token 取得、expires_in − 300 s 提前更新、401 重取一次 token、請求逾時設定。
"""

from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
import respx
from pydantic import SecretStr

from app.domain.places import load_places
from app.domain.polylines import elevated_ranges, load_polylines
from app.infrastructure.clock import FakeClock
from app.infrastructure.tdx_adapters import (
    TAIPEI,
    AdapterError,
    parse_cms_live,
    parse_cms_static,
    parse_sections,
    parse_vds,
    records,
)
from app.infrastructure.tdx_client import TdxClient, TdxError

SAMPLES = Path(__file__).resolve().parents[1] / "fixtures" / "tdx_samples"


def load(name: str):
    return json.loads((SAMPLES / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def boards():
    return parse_cms_static(load("cms_static"))


# ---------- adapter：樣本 → 領域物件 ----------

def test_cms_static_to_boards(boards) -> None:
    assert boards
    assert {b.highway for b in boards.values()} >= {"1", "2", "3", "5"}
    for b in boards.values():
        assert b.direction in (None, "N", "S", "E", "W")
        assert isinstance(b.km, float)
    b = boards["CMS-N2-E-2.900-M"]
    assert (b.highway, b.elevated, b.direction, b.km, b.mainline) == ("2", False, "E", 2.9, True)
    # 高架以 RoadID 00001A 判定（真實 CMSID 無「-高架」字尾）
    h = boards["CMS-N1-S-15.800-M"]
    assert (h.highway, h.elevated, h.level) == ("1", True, "elevated")


def test_cms_live_messages_and_data_time(boards) -> None:
    body = load("cms_live")
    live = parse_cms_live(body, boards)
    assert live.records
    assert all(r.board.id in boards for r in live.records)
    assert live.data_time is not None
    assert live.data_time.utcoffset() == timedelta(hours=8)
    assert live.data_time.tzinfo == TAIPEI
    # T001 定案：資料時間取根層 UpdateTime（各筆只有 DataCollectTime）
    assert live.data_time.isoformat() == body["UpdateTime"]
    n_msgs = sum(len(r["Messages"]) for r in body["CMSLives"] if r["CMSID"] in boards)
    assert len(live.records) == n_msgs  # Messages 陣列逐則展開


def test_cms_live_data_time_falls_back_to_record_max(boards) -> None:
    body = load("cms_live")
    body = {k: v for k, v in body.items() if k != "UpdateTime"}
    recs = body["CMSLives"]
    recs[0] = {**recs[0], "UpdateTime": "2026-12-12T00:59:00Z"}  # UTC → 08:59 台北
    live = parse_cms_live(body, boards)
    assert live.data_time is not None
    assert live.data_time.isoformat() == "2026-12-12T08:59:00+08:00"


def test_cms_live_skips_inactive_boards_and_unknown_ids(boards) -> None:
    some = next(iter(boards))
    body = {"UpdateTime": "2026-12-12T08:43:00+08:00", "CMSLives": [
        {"CMSID": some, "Status": 1, "Messages": [{"Type": 0, "Text": "停用"}]},
        {"CMSID": some, "Status": "0", "MessageStatus": "0", "Messages": [{"Type": 0, "Text": "無訊息"}]},
        {"CMSID": "NOT-EXIST", "Status": 0, "Messages": [{"Type": 0, "Text": "未知看板"}]},
        {"CMSID": some, "Status": 0, "Messages": {"Message": [{"Type": 1, "Text": "至新竹約 8 分"}]}},
    ]}
    live = parse_cms_live(body, boards)
    assert [(r.text, r.type) for r in live.records] == [("至新竹約 8 分", "1")]


def test_sections_to_places() -> None:
    secs = parse_sections(load("section"))
    assert secs
    places = load_places(secs)
    assert set(places) == {"1", "2", "3", "5"}
    # Section 起訖名稱不帶「交流道」字尾；同名取第一個出現的里程
    assert places["1"] == {"基隆端": 0.0, "基隆": 1.1, "八堵": 2.6, "大華系統": 5.0, "五堵": 6.8, "汐止": 10.5}
    assert places["5"] == {"南港系統": 0.0, "石碇": 4.0, "坪林交控": 14.7, "頭城": 30.3, "宜蘭": 38.6}


def test_vds_to_polyline_anchors(boards) -> None:
    vds = parse_vds(load("vd_static"))
    assert vds
    lines = load_polylines(vds, boards.values())
    assert lines
    for ln in lines:
        assert len(ln.points) >= 2
        assert [p[0] for p in ln.points] == sorted(p[0] for p in ln.points)
    keys = {(ln.highway, ln.elevated, ln.direction) for ln in lines}
    assert keys == {("1", False, "S"), ("2", False, "E"), ("3", False, "S"), ("5", False, "S")}
    # 樣本只有 1 塊高架看板、無高架 VD：不足 2 個錨點，不成高架折線
    assert elevated_ranges(lines) == []
    # 聯絡道 VD（000030「南港聯絡道」）不進國 3 折線
    n3 = next(ln for ln in lines if ln.highway == "3")
    assert 0.04 not in [p[0] for p in n3.points]


def test_records_rejects_unknown_shape() -> None:
    with pytest.raises(AdapterError):
        records({"foo": 1}, "cms_static")
    with pytest.raises(AdapterError):
        records("x", "section")
    assert records([{"a": 1}, 3], "vd_static") == [{"a": 1}]


# ---------- TdxClient：token、401、逾時 ----------

BASE = "https://tdx.example.test/api/basic"
AUTH = "https://tdx.example.test/auth/token"
LIVE_URL = BASE + "/v2/Road/Traffic/Live/CMS/Freeway"


def make_client(clock: FakeClock, timeout: float = 7.5) -> TdxClient:
    return TdxClient(base_url=BASE, auth_url=AUTH, client_id=SecretStr("cid"), client_secret=SecretStr("csec"),
                     timeout_sec=timeout, clock=clock)


@respx.mock
async def test_token_obtained_with_client_credentials_and_bearer_used() -> None:
    token = respx.post(AUTH).mock(return_value=httpx.Response(200, json={"access_token": "tok-1", "expires_in": 86400}))
    data = respx.get(LIVE_URL).mock(return_value=httpx.Response(200, json={"CMSLives": []}))
    client = make_client(FakeClock())
    assert await client.fetch("cms_live") == {"CMSLives": []}
    form = dict(x.split("=") for x in token.calls[0].request.content.decode().split("&"))
    assert form == {"grant_type": "client_credentials", "client_id": "cid", "client_secret": "csec"}
    req = data.calls[0].request
    assert req.headers["Authorization"] == "Bearer tok-1"
    assert req.url.params["$format"] == "JSON"
    await client.aclose()


@respx.mock
async def test_token_refreshed_300s_before_expiry() -> None:
    tokens = iter(["tok-1", "tok-2"])
    token = respx.post(AUTH).mock(side_effect=lambda req: httpx.Response(
        200, json={"access_token": next(tokens), "expires_in": 1000}))
    data = respx.get(LIVE_URL).mock(return_value=httpx.Response(200, json=[]))
    clock = FakeClock()
    client = make_client(clock)
    await client.fetch("cms_live")
    clock.advance(699)  # 1000 − 300 − 1：仍有效
    await client.fetch("cms_live")
    assert token.call_count == 1
    clock.advance(1)  # 到達 expires_in − 300
    await client.fetch("cms_live")
    assert token.call_count == 2
    assert data.calls[-1].request.headers["Authorization"] == "Bearer tok-2"
    await client.aclose()


@respx.mock
async def test_401_refetches_token_once() -> None:
    tokens = iter(["old", "new"])
    token = respx.post(AUTH).mock(side_effect=lambda req: httpx.Response(
        200, json={"access_token": next(tokens), "expires_in": 86400}))
    data = respx.get(LIVE_URL).mock(side_effect=[httpx.Response(401), httpx.Response(200, json={"ok": 1})])
    client = make_client(FakeClock())
    assert await client.fetch("cms_live") == {"ok": 1}
    assert token.call_count == 2
    assert [c.request.headers["Authorization"] for c in data.calls] == ["Bearer old", "Bearer new"]
    await client.aclose()


@respx.mock
async def test_401_twice_raises_without_storm() -> None:
    token = respx.post(AUTH).mock(return_value=httpx.Response(200, json={"access_token": "t", "expires_in": 86400}))
    data = respx.get(LIVE_URL).mock(return_value=httpx.Response(401))
    client = make_client(FakeClock())
    with pytest.raises(TdxError) as ei:
        await client.fetch("cms_live")
    assert ei.value.status == 401
    assert (token.call_count, data.call_count) == (2, 2)
    await client.aclose()


@pytest.mark.parametrize("status", [429, 500, 503])
@respx.mock
async def test_429_and_5xx_fail_once(status: int) -> None:
    respx.post(AUTH).mock(return_value=httpx.Response(200, json={"access_token": "t", "expires_in": 86400}))
    data = respx.get(LIVE_URL).mock(return_value=httpx.Response(status))
    client = make_client(FakeClock())
    with pytest.raises(TdxError) as ei:
        await client.fetch("cms_live")
    assert (ei.value.status, data.call_count) == (status, 1)
    await client.aclose()


@respx.mock
async def test_request_timeout_from_setting() -> None:
    respx.post(AUTH).mock(return_value=httpx.Response(200, json={"access_token": "t", "expires_in": 86400}))
    data = respx.get(LIVE_URL).mock(return_value=httpx.Response(200, json=[]))
    client = make_client(FakeClock(), timeout=4.25)
    await client.fetch("cms_live")
    timeout = data.calls[0].request.extensions["timeout"]
    assert set(timeout.values()) == {4.25}
    await client.aclose()


@respx.mock
async def test_timeout_raises_tdx_error() -> None:
    respx.post(AUTH).mock(return_value=httpx.Response(200, json={"access_token": "t", "expires_in": 86400}))
    respx.get(LIVE_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    client = make_client(FakeClock())
    with pytest.raises(TdxError) as ei:
        await client.fetch("cms_live")
    assert (ei.value.status, ei.value.reason) == (None, "timeout")
    await client.aclose()
