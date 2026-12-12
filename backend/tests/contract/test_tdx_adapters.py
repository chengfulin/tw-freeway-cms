"""T028：TDX adapter 契約測試（research R-2）。

以 backend/tests/fixtures/tdx_samples/*.json（T001 真實樣本）驗證四個 adapter；真實樣本未就緒時改用
tdx_samples/provisional/（T002 暫定樣本）執行、不 skip，並以警告與測試 id 標示「暫定樣本」。
另以 respx 驗證 TdxClient 的 token 取得、expires_in − 300 s 提前更新、401 重取一次 token、請求逾時設定。
"""

from __future__ import annotations

import json
import warnings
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
NAMES = ("cms_static", "cms_live", "section", "vd_static")
REAL = all((SAMPLES / f"{n}.json").is_file() for n in NAMES)
SAMPLE_DIR = SAMPLES if REAL else SAMPLES / "provisional"
SAMPLE_KIND = "真實樣本" if REAL else "暫定樣本"
SAMPLE_ID = "real-sample" if REAL else "provisional-sample"


def load(name: str):
    return json.loads((SAMPLE_DIR / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module", autouse=True)
def announce_sample_kind():
    if not REAL:
        warnings.warn("TDX adapter 契約測試使用暫定樣本（T002 provisional，非 research R-2 驗證）", UserWarning,
                      stacklevel=1)


@pytest.fixture(scope="module")
def boards():
    return parse_cms_static(load("cms_static"))


# ---------- adapter：樣本 → 領域物件 ----------

@pytest.mark.parametrize("kind", [SAMPLE_KIND], ids=[SAMPLE_ID])
def test_cms_static_to_boards(boards, kind) -> None:
    assert boards, kind
    assert {b.highway for b in boards.values()} >= {"1", "2", "3", "5"}
    for b in boards.values():
        assert b.direction in (None, "N", "S", "E", "W")
        assert isinstance(b.km, float)
    if not REAL:
        b = boards["CMS-N1-N-108.5-M"]
        assert (b.highway, b.elevated, b.direction, b.km, b.mainline) == ("1", False, "N", 108.5, True)
        assert (b.lat, b.lon) == (24.6905, 120.9012)
        assert b.section == "頭份–新竹系統"
        h = boards["CMS-N1H-S-28.0-M-高架"]
        assert (h.highway, h.elevated, h.level) == ("1", True, "elevated")


@pytest.mark.parametrize("kind", [SAMPLE_KIND], ids=[SAMPLE_ID])
def test_cms_live_messages_and_data_time(boards, kind) -> None:
    body = load("cms_live")
    live = parse_cms_live(body, boards)
    assert live.records, kind
    assert all(r.board.id in boards for r in live.records)
    assert live.data_time is not None
    assert live.data_time.utcoffset() == timedelta(hours=8)
    assert live.data_time.tzinfo == TAIPEI
    if not REAL:
        assert live.data_time.isoformat() == "2026-12-12T08:43:00+08:00"
        texts = [r.text for r in live.records if r.board.id == "CMS-N3-S-29.5-M"]
        assert texts == ["國3南向32K事故 外側車道封閉", "注意車距 減速慢行"]  # Messages 巢狀陣列逐則展開
        assert {r.type for r in live.records} == {"0"}


def test_cms_live_data_time_falls_back_to_record_max(boards) -> None:
    body = load("cms_live")
    body = {k: v for k, v in body.items() if k != "UpdateTime"}
    recs = body["CMSLives"] if "CMSLives" in body else records(body, "cms_live")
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


@pytest.mark.parametrize("kind", [SAMPLE_KIND], ids=[SAMPLE_ID])
def test_sections_to_places(kind) -> None:
    secs = parse_sections(load("section"))
    assert secs, kind
    places = load_places(secs)
    assert set(places) == {"1", "2", "3", "5"}
    if not REAL:
        assert places["1"] == {"圓山": 23.4, "台北": 25.4, "新竹系統": 99.6, "新竹": 95.6}  # 高架 Section 不取
        assert "港西端" not in places["2"]  # 聯絡道（RoadName 不符）排除
        assert places["3"] == {"安坑": 31.1, "中和": 35.8}


@pytest.mark.parametrize("kind", [SAMPLE_KIND], ids=[SAMPLE_ID])
def test_vds_to_polyline_anchors(boards, kind) -> None:
    vds = parse_vds(load("vd_static"))
    assert vds, kind
    lines = load_polylines(vds, boards.values())
    assert lines
    for ln in lines:
        assert len(ln.points) >= 2
        assert [p[0] for p in ln.points] == sorted(p[0] for p in ln.points)
    if not REAL:
        keys = {(ln.highway, ln.elevated, ln.direction) for ln in lines}
        assert ("1", False, "S") in keys and ("3", False, "S") in keys
        hi = next(ln for ln in lines if ln.elevated)
        assert [p[0] for p in hi.points] == [28.0, 30.0]  # VD＋主線高架看板
        assert elevated_ranges(lines) == [(28.0, 30.0)]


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
