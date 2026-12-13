"""T029（FR-056、§CP-2）：TDX 失敗記錄為單行 JSON WARNING，且任何輸出都不含憑證、token、Authorization。"""

from __future__ import annotations

import io
import json
import logging

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.application.cached_dataset import CachedDataset, UpstreamUnavailable
from app.config import DEFAULT_TDX_AUTH_URL, DEFAULT_TDX_BASE_URL, Settings
from app.infrastructure.clock import FakeClock
from app.infrastructure.logging import JsonFormatter, Redactor, configure_logging
from app.infrastructure.tdx_client import TdxClient, TdxError
from app.main import create_app

CLIENT_ID = "cid-LEAK-CHECK-7f3a9"
CLIENT_SECRET = "csec-LEAK-CHECK-b81e2"
ACCESS_TOKEN = "tok-LEAK-CHECK-5c0d4"
FORBIDDEN = (CLIENT_ID, CLIENT_SECRET, ACCESS_TOKEN, "Authorization", "authorization")
LIVE_URL = DEFAULT_TDX_BASE_URL + "/v2/Road/Traffic/Live/CMS/Freeway"


@pytest.fixture
def json_log():
    """JSON handler 寫到 StringIO（同 production 寫 stdout 的內容）；另以 capsys 檢查實際 stdout。"""
    buf = io.StringIO()
    handler = configure_logging("INFO", [CLIENT_ID, CLIENT_SECRET], stream=buf)
    yield buf
    logging.getLogger().removeHandler(handler)


def assert_clean(text: str) -> None:
    for s in FORBIDDEN:
        assert s not in text, f"輸出含機密字串：{s!r}"


def mock_token() -> respx.Route:
    return respx.post(DEFAULT_TDX_AUTH_URL).mock(
        return_value=httpx.Response(200, json={"access_token": ACCESS_TOKEN, "expires_in": 86400}))


def make_client(clock: FakeClock) -> TdxClient:
    return TdxClient(base_url=DEFAULT_TDX_BASE_URL, auth_url=DEFAULT_TDX_AUTH_URL, client_id=SecretStr(CLIENT_ID),
                     client_secret=SecretStr(CLIENT_SECRET), timeout_sec=10, clock=clock)


FAILURES = {
    "5xx": (lambda: httpx.Response(503, text=f"upstream down Bearer {ACCESS_TOKEN}"), 503),
    "timeout": (httpx.ReadTimeout, None),
    "401": (lambda: httpx.Response(401, text="invalid token"), 401),
    "429": (lambda: httpx.Response(429, headers={"Retry-After": "30"}), 429),
}


def failing_route(kind: str) -> None:
    make, _ = FAILURES[kind]
    if kind == "timeout":
        respx.get(LIVE_URL).mock(side_effect=httpx.ReadTimeout(f"timeout Authorization: Bearer {ACCESS_TOKEN}"))
    else:
        respx.get(LIVE_URL).mock(side_effect=lambda req: make())


@pytest.mark.parametrize("with_cache", [True, False], ids=["stale-cache", "no-cache"])
@pytest.mark.parametrize("kind", list(FAILURES))
@respx.mock
async def test_fetch_failure_logged_as_single_json_line(kind: str, with_cache: bool, json_log,
                                                        capsys: pytest.CaptureFixture[str],
                                                        caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)
    clock = FakeClock()
    client = make_client(clock)
    ds = CachedDataset("cms_live", lambda: client.fetch("cms_live"), ttl_sec=60, clock=clock, backoff_sec=20)
    mock_token()
    if with_cache:
        respx.get(LIVE_URL).mock(return_value=httpx.Response(200, json={"CMSLives": []}))
        await ds.get()
        clock.advance(61)
        respx.routes.clear()
        mock_token()
    failing_route(kind)

    exc_texts: list[str] = []
    if with_cache:
        assert (await ds.get()).stale_from_cache
    else:
        with pytest.raises(UpstreamUnavailable) as ei:
            await ds.get()
        exc_texts += [str(ei.value), repr(ei.value)]
    # 直接呼叫 client 取得原始例外，檢查其訊息
    with pytest.raises(TdxError) as raw:
        await client.fetch("cms_live")
    exc_texts += [str(raw.value), repr(raw.value)]
    await client.aclose()

    out = json_log.getvalue()
    assert_clean(capsys.readouterr().out)
    lines = [json.loads(line) for line in out.splitlines() if line.strip()]
    failed = [x for x in lines if x.get("event") == "tdx_fetch_failed"]
    assert len(failed) == 1
    rec = failed[0]
    assert rec["severity"] == "WARNING"
    assert rec["dataset"] == "cms_live"
    assert rec["http_status"] == FAILURES[kind][1]
    assert isinstance(rec["duration_ms"], (int, float))
    assert rec["served_stale_cache"] is with_cache
    assert "\n" not in out.splitlines()[0]

    assert_clean(out)
    assert_clean(caplog.text)
    for r in caplog.records:
        assert_clean(r.getMessage())
        assert_clean(json.dumps(getattr(r, "fields", {}), ensure_ascii=False, default=str))
    for t in exc_texts:
        assert_clean(t)
    assert_clean(ds.last_error or "")


@respx.mock
async def test_token_endpoint_failure_logged_without_secrets(json_log, capsys) -> None:
    respx.post(DEFAULT_TDX_AUTH_URL).mock(return_value=httpx.Response(401, text=f"bad client {CLIENT_ID}"))
    clock = FakeClock()
    client = make_client(clock)
    ds = CachedDataset("cms_static", lambda: client.fetch("cms_static"), ttl_sec=60, clock=clock, backoff_sec=20)
    with pytest.raises(UpstreamUnavailable):
        await ds.get()
    await client.aclose()
    out = json_log.getvalue() + capsys.readouterr().out
    rec = next(json.loads(x) for x in out.splitlines() if "tdx_fetch_failed" in x)
    assert (rec["dataset"], rec["http_status"]) == ("cms_static", 401)
    assert_clean(out)


def test_formatter_redacts_secrets_and_auth_patterns() -> None:
    fmt = JsonFormatter(Redactor([CLIENT_ID, CLIENT_SECRET]))
    rec = logging.LogRecord("x", logging.WARNING, __file__, 1,
                            f"Authorization: Bearer {ACCESS_TOKEN} id={CLIENT_ID} access_token={ACCESS_TOKEN}",
                            None, None)
    rec.fields = {"secret": CLIENT_SECRET}
    line = fmt.format(rec)
    json.loads(line)
    assert_clean(line)


@respx.mock
def test_health_upstream_and_503_have_no_secrets(json_log, capsys) -> None:
    respx.post(DEFAULT_TDX_AUTH_URL).mock(return_value=httpx.Response(200, json={"access_token": ACCESS_TOKEN,
                                                                                 "expires_in": 86400}))
    respx.get(url__startswith=DEFAULT_TDX_BASE_URL).mock(
        return_value=httpx.Response(500, text=f"echo Bearer {ACCESS_TOKEN}"))
    settings = Settings(app_env="development", tdx_mode="live", tdx_client_id=CLIENT_ID,
                        tdx_client_secret=CLIENT_SECRET)
    app = create_app(settings, prewarm=False, configure_logs=False)
    with TestClient(app) as c:
        r = c.get("/api/v1/highways/1/status")
        assert r.status_code == 503
        assert r.json()["code"] == "UPSTREAM_UNAVAILABLE"
        assert_clean(r.text)
        h = c.get("/api/v1/health")
        assert h.status_code == 200
        upstream = h.json()["upstream"]
        assert any(v["lastError"] for v in upstream.values())
        assert_clean(h.text)
    assert "tdx_fetch_failed" in json_log.getvalue()
    assert_clean(json_log.getvalue())
    assert_clean(capsys.readouterr().out)
