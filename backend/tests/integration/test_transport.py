"""T034（FR-008、research R-4、R-10）：速率限制、安全標頭、/docs 開關、無 CORS、SPA 靜態檔、情境 header 開關。"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.infrastructure.fake_tdx import FakeTdxTransport
from app.main import create_app
from app.transport.rate_limit import MAX_KEYS, SlidingWindowLimiter, client_ip

CSP = "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
LIVE_CREDS = {"tdx_client_id": "cid", "tdx_client_secret": "csec"}


def make_client(static_dir: Path | None = None, **overrides) -> TestClient:
    kw = {"app_env": "test", "tdx_mode": "fixture", **overrides}
    if static_dir is not None:
        kw["static_dir"] = str(static_dir)
    settings = Settings(**kw)
    transport = FakeTdxTransport() if settings.tdx_mode == "live" else None  # live 模式也不打真實 TDX
    return TestClient(create_app(settings, transport=transport, prewarm=False, configure_logs=False))


@pytest.fixture
def spa_dir(tmp_path: Path) -> Path:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>SPA</title>", encoding="utf-8")
    (tmp_path / "assets" / "index-AbC123xy.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "favicon.ico").write_bytes(b"\x00")
    return tmp_path


# ---------- 速率限制 ----------

def test_rate_limit_returns_429_per_ip() -> None:
    with make_client(rate_limit_per_minute=3, trusted_proxy_hops=1) as c:
        for _ in range(3):
            assert c.get("/api/v1/health").status_code == 200
        r = c.get("/api/v1/health")
        assert r.status_code == 429
        assert r.json()["code"] == "RATE_LIMITED"
        assert set(r.json()) == {"code", "message", "details"}
        assert int(r.headers["retry-after"]) >= 1
        assert r.headers["x-content-type-options"] == "nosniff"  # 錯誤回應也有安全標頭
        # 其他 IP 不受影響
        assert c.get("/api/v1/health", headers={"X-Forwarded-For": "203.0.113.9"}).status_code == 200


def test_rate_limit_uses_rightmost_forwarded_for() -> None:
    with make_client(rate_limit_per_minute=2, trusted_proxy_hops=1) as c:
        for spoof in ("1.1.1.1", "2.2.2.2"):
            assert c.get("/api/v1/health", headers={"X-Forwarded-For": f"{spoof}, 198.51.100.7"}).status_code == 200
        # 最左段換成任何值都算同一個 IP（最右段）
        r = c.get("/api/v1/health", headers={"X-Forwarded-For": "9.9.9.9, 198.51.100.7"})
        assert r.status_code == 429
        assert c.get("/api/v1/health", headers={"X-Forwarded-For": "198.51.100.7, 198.51.100.8"}).status_code == 200


def test_rate_limit_ignores_forwarded_for_without_trusted_proxy() -> None:
    """§DEP-7：未設定可信代理（compose 直連）時 XFF 可被偽造，一律以連線 IP 計數。"""
    with make_client(rate_limit_per_minute=2) as c:
        for spoof in ("1.1.1.1", "2.2.2.2"):
            assert c.get("/api/v1/health", headers={"X-Forwarded-For": spoof}).status_code == 200
        assert c.get("/api/v1/health", headers={"X-Forwarded-For": "3.3.3.3"}).status_code == 429


def test_rate_limit_two_trusted_hops_uses_second_from_right() -> None:
    """外部 LB → Cloud Run：兩層代理各附加一段，用戶端 IP 為右數第 2 段。"""
    def get(xff: str) -> int:
        return c.get("/api/v1/health", headers={"X-Forwarded-For": xff}).status_code

    with make_client(rate_limit_per_minute=1, trusted_proxy_hops=2) as c:
        assert get("9.9.9.9, 198.51.100.7, 35.191.0.1") == 200
        assert get("8.8.8.8, 198.51.100.7, 35.191.0.2") == 429  # 偽造的最左段與 LB 段都不影響
        assert get("198.51.100.8, 35.191.0.1") == 200


def test_rate_limit_too_few_forwarded_entries_falls_back_to_peer() -> None:
    with make_client(rate_limit_per_minute=1, trusted_proxy_hops=2) as c:
        assert c.get("/api/v1/health", headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 200
        assert c.get("/api/v1/health", headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 429


@pytest.mark.parametrize(("headers", "hops", "expected"), [
    ([(b"x-forwarded-for", b"1.1.1.1, 2.2.2.2"), (b"x-forwarded-for", b"3.3.3.3")], 1, "3.3.3.3"),  # 多行依序串接
    ([(b"x-forwarded-for", b"1.1.1.1, 2.2.2.2"), (b"x-forwarded-for", b"3.3.3.3")], 2, "2.2.2.2"),
    ([(b"x-forwarded-for", b"1.1.1.1, ")], 1, "10.0.0.1"),  # 末段為空 → 連線 IP
    ([(b"x-forwarded-for", b"1.1.1.1")], 3, "10.0.0.1"),  # 段數不足
    ([(b"x-forwarded-for", b"1.1.1.1")], 0, "10.0.0.1"),  # 不信任 XFF
    ([], 1, "10.0.0.1"),
])
def test_client_ip_edges(headers: list, hops: int, expected: str) -> None:
    assert client_ip({"headers": headers, "client": ("10.0.0.1", 5000)}, hops) == expected


def test_rate_limit_only_counts_api(spa_dir: Path) -> None:
    with make_client(spa_dir, rate_limit_per_minute=1) as c:
        for _ in range(5):
            assert c.get("/").status_code == 200
        assert c.get("/api/v1/health").status_code == 200


def test_sliding_window_expires() -> None:
    t = [0.0]
    lim = SlidingWindowLimiter(2, now=lambda: t[0])
    assert lim.hit("a")[0] and lim.hit("a")[0]
    ok, retry = lim.hit("a")
    assert not ok and retry == 60
    t[0] = 59.9
    assert not lim.hit("a")[0]
    t[0] = 60.0
    assert lim.hit("a")[0]


def test_limiter_keys_lru_capped_at_10000() -> None:
    assert MAX_KEYS == 10_000
    lim = SlidingWindowLimiter(5)
    lim.hit("ip-0")
    lim.hit("ip-1")
    for i in range(2, MAX_KEYS + 1):
        lim.hit(f"ip-{i}")
        if i == 5000:
            lim.hit("ip-1")  # 最近使用 → 不被淘汰
    assert len(lim) == MAX_KEYS
    assert "ip-0" not in lim  # 最久未用者被淘汰
    assert "ip-1" in lim
    lim.hit("ip-new")
    assert len(lim) == MAX_KEYS


# ---------- 008 限流規則表（FR-016、FR-021；research R-8）----------
# RateLimitMiddleware 接收 rules＝((路徑前綴, limiter), ...)：第一個符合的前綴生效，皆不符則不限制。
# main.py 以 (("/api/agent/", shared), ("/api/", shared)) 讓兩群共用同一個 limiter（合計計數）。

def _rules_client(rules) -> TestClient:
    from starlette.applications import Starlette
    from starlette.middleware import Middleware
    from starlette.responses import PlainTextResponse
    from starlette.routing import Route

    from app.transport.rate_limit import RateLimitMiddleware

    async def ok(_):
        return PlainTextResponse("ok")

    app = Starlette(routes=[Route("/{path:path}", ok)], middleware=[Middleware(RateLimitMiddleware, rules=rules)])
    return TestClient(app)


def test_008_fr021_first_matching_rule_wins() -> None:
    agent, web = SlidingWindowLimiter(1), SlidingWindowLimiter(2)
    with _rules_client((("/api/agent/", agent), ("/api/", web))) as c:
        assert c.get("/api/agent/v1/conditions").status_code == 200
        assert c.get("/api/agent/v1/places").status_code == 429  # agent 規則先符合，不再落到 /api/
        assert c.get("/api/v1/health").status_code == 200
        assert c.get("/api/v1/health").status_code == 200
        r = c.get("/api/v1/health")
        assert r.status_code == 429 and r.json()["code"] == "RATE_LIMITED"
    assert len(agent) == len(web) == 1  # 各 limiter 只有 1 個 IP key


def test_008_fr021_no_matching_rule_not_limited() -> None:
    lim = SlidingWindowLimiter(1)
    with _rules_client((("/api/", lim),)) as c:
        for path in ("/", "/route/result", "/apix", "/api"):
            for _ in range(3):
                assert c.get(path).status_code == 200, path
    assert len(lim) == 0


def test_008_fr021_empty_rules_never_limit() -> None:
    with _rules_client(()) as c:
        for _ in range(3):
            assert c.get("/api/v1/health").status_code == 200


def test_008_us4_5_shared_limiter_counts_both_groups() -> None:
    """兩群指向同一個 limiter 時合計計數（US4-5）。"""
    shared = SlidingWindowLimiter(3)
    with _rules_client((("/api/agent/", shared), ("/api/", shared))) as c:
        assert c.get("/api/agent/v1/conditions").status_code == 200
        assert c.get("/api/v1/health").status_code == 200
        assert c.get("/api/agent/v1/places").status_code == 200
        assert c.get("/api/v1/health").status_code == 429
        assert c.get("/api/agent/v1/conditions").status_code == 429


def test_008_us4_5_app_counts_agent_and_web_together() -> None:
    """create_app 的設定：agent 群組與 web 群組合計同一個每 IP 限額。"""
    with make_client(rate_limit_per_minute=2) as c:
        assert c.get("/api/agent/v1/places?name=x").status_code != 429
        assert c.get("/api/v1/health").status_code == 200
        r = c.get("/api/agent/v1/conditions?highway=1&from=1&to=2")
        assert r.status_code == 429 and r.json()["code"] == "RATE_LIMITED"
        assert c.get("/api/v1/health").status_code == 429

# ---------- 安全標頭、CORS、docs ----------

@pytest.mark.parametrize("path", ["/api/v1/health", "/api/v1/highways/1/status", "/api/v1/nope", "/"])
def test_security_headers_everywhere(spa_dir: Path, path: str) -> None:
    with make_client(spa_dir) as c:
        r = c.get(path)
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["content-security-policy"] == CSP
    assert r.headers["referrer-policy"] == "same-origin"
    assert r.headers["permissions-policy"] == "geolocation=(self)"


def test_csp_extra_sources_appended() -> None:
    with make_client(csp_extra_sources="https://a.example  https://b.example") as c:
        csp = c.get("/api/v1/health").headers["content-security-policy"]
    assert csp == ("default-src 'self' https://a.example https://b.example; frame-ancestors 'none'; "
                   "base-uri 'self'; object-src 'none'")


def test_no_cors_headers() -> None:
    with make_client() as c:
        r = c.get("/api/v1/health", headers={"Origin": "https://evil.example"})
        pre = c.options("/api/v1/health", headers={"Origin": "https://evil.example",
                                                  "Access-Control-Request-Method": "GET"})
    for resp in (r, pre):
        assert not any(k.lower().startswith("access-control-") for k in resp.headers)


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_docs_hidden_in_production(spa_dir: Path, path: str) -> None:
    with make_client(spa_dir, app_env="production", tdx_mode="live", **LIVE_CREDS) as c:
        r = c.get(path)
    assert r.status_code == 404
    assert r.json()["code"] == "NOT_FOUND"


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_docs_available_in_development(path: str) -> None:
    with make_client(app_env="development") as c:
        assert c.get(path).status_code == 200


# ---------- SPA 靜態檔 ----------

def test_spa_index_and_fallback(spa_dir: Path) -> None:
    with make_client(spa_dir) as c:
        for path in ("/", "/route/result", "/ahead", "/index.html"):
            r = c.get(path)
            assert r.status_code == 200, path
            assert "<title>SPA</title>" in r.text
            assert r.headers["cache-control"] == "no-cache"


def test_spa_hashed_assets_immutable(spa_dir: Path) -> None:
    with make_client(spa_dir) as c:
        r = c.get("/assets/index-AbC123xy.js")
        assert r.status_code == 200
        assert r.headers["cache-control"] == "public, max-age=31536000, immutable"
        assert c.get("/favicon.ico").headers["cache-control"] == "no-cache"
        assert c.get("/assets/missing-12345678.js").status_code == 404
        escaped = c.get("/%2e%2e/%2e%2e/backend/pyproject.toml")  # 不得跳出 STATIC_DIR
        assert escaped.status_code == 404
        assert "tw-freeway-cms-backend" not in escaped.text


def test_api_paths_never_fall_back_to_spa(spa_dir: Path) -> None:
    with make_client(spa_dir) as c:
        r = c.get("/api/v1/unknown")
        assert r.status_code == 404 and r.json()["code"] == "NOT_FOUND"
        assert c.get("/api").status_code == 404


def test_missing_static_dir_gives_404(tmp_path: Path) -> None:
    with make_client(tmp_path / "nope") as c:
        assert c.get("/").status_code == 404


# ---------- X-Fixture-Scenario 只在 test＋fixture 生效 ----------

def scenario_texts(c: TestClient, header: str | None) -> list[str]:
    headers = {"X-Fixture-Scenario": header} if header else {}
    r = c.get("/api/v1/highways/3/status", headers=headers)
    assert r.status_code == 200
    return [m["text"] for m in r.json()["messages"]]


def test_scenario_header_effective_in_test_fixture() -> None:
    with make_client() as c:
        base = scenario_texts(c, None)
        assert "注意側風 減速慢行" in scenario_texts(c, "A")
        assert "注意側風 減速慢行" not in base
        assert scenario_texts(c, "nonsense") == base
        assert scenario_texts(c, None) == base  # 情境請求不影響其他請求


@pytest.mark.parametrize("scn", ["J", "K"])
def test_scenario_header_accepts_v7_scenarios_j_k(scn: str) -> None:
    """003 T005：v7 fixture 情境 J、K 為允許值（大小寫不拘）；非 test 環境一律不認（見下一測試）。"""
    with make_client() as c:
        ds = c.app.state.services.datasets
        assert scn in ds.scenarios
        assert ds.normalize_scenario(scn) == scn
        for header in (scn, scn.lower()):
            r = c.get("/api/v1/highways/1/status", headers={"X-Fixture-Scenario": header})
            assert r.status_code == 200


@pytest.mark.parametrize("overrides", [
    {"app_env": "development"},
    {"app_env": "production", "tdx_mode": "live", **LIVE_CREDS},
    {"app_env": "test", "tdx_mode": "live", **LIVE_CREDS},
], ids=["development-fixture", "production-live", "test-live"])
@pytest.mark.parametrize("scn", ["J", "K"])
def test_scenario_header_j_k_rejected_outside_test_fixture(overrides: dict, scn: str) -> None:
    with make_client(**overrides) as c:
        assert c.app.state.services.datasets.normalize_scenario(scn) is None
        r0 = c.get("/api/v1/highways/1/status")
        r1 = c.get("/api/v1/highways/1/status", headers={"X-Fixture-Scenario": scn})
    assert r0.status_code == r1.status_code == 200
    assert r0.json() == r1.json()


@pytest.mark.parametrize("overrides", [
    {"app_env": "development"},
    {"app_env": "production", "tdx_mode": "live", **LIVE_CREDS},
    {"app_env": "test", "tdx_mode": "live", **LIVE_CREDS},
], ids=["development-fixture", "production-live", "test-live"])
def test_scenario_header_ignored_elsewhere(overrides: dict) -> None:
    with make_client(**overrides) as c:
        r0 = c.get("/api/v1/highways/3/status")
        r1 = c.get("/api/v1/highways/3/status", headers={"X-Fixture-Scenario": "A"})
    assert r0.status_code == r1.status_code == 200
    assert r0.json() == r1.json()


def test_008_us4_5_mixed_conditions_and_status_share_limit_with_retry_after() -> None:
    """US4-5（FR-016、FR-021）：混合呼叫 conditions 與 web /status，合計超過每分鐘上限即 429；兩群的 429 都帶
    Retry-After，agent 群組的 429 符合 008 契約的 RateLimited（Error）。"""
    from tests.contract.agent_contract import assert_agent_conforms

    conditions = "/api/agent/v1/conditions?highway=1&from=10&to=20"
    with make_client(rate_limit_per_minute=4) as c:
        assert c.get(conditions).status_code == 200
        assert c.get("/api/v1/highways/1/status").status_code == 200
        assert c.get(conditions).status_code == 200
        assert c.get("/api/v1/highways/1/status").status_code == 200
        agent = c.get(conditions)
        web = c.get("/api/v1/highways/1/status")
    for r in (agent, web):
        assert r.status_code == 429
        assert r.json()["code"] == "RATE_LIMITED"
        assert set(r.json()) == {"code", "message", "details"}
        assert int(r.headers["retry-after"]) >= 1
    assert_agent_conforms(agent.json(), "/conditions", 429)


# ---------- 未預期例外（審查 R1／R2）----------

def test_unexpected_error_returns_500_internal_with_headers(monkeypatch) -> None:
    app = create_app(Settings(app_env="test", tdx_mode="fixture"), prewarm=False, configure_logs=False)

    async def boom() -> None:
        raise RuntimeError("secret-internal-detail /srv/app/x.py")

    monkeypatch.setattr(app.state.services.master, "highways", boom)
    with TestClient(app, raise_server_exceptions=False) as c:
        r = c.get("/api/v1/highways")
    assert r.status_code == 500
    assert r.json()["code"] == "INTERNAL"
    assert "secret-internal-detail" not in r.text and "Traceback" not in r.text and "/srv/" not in r.text
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["content-security-policy"] == CSP


def test_nul_in_path_returns_404(spa_dir: Path) -> None:
    with make_client(spa_dir) as c:
        r = c.get("/%00")
    assert r.status_code == 404
    assert r.headers["content-security-policy"] == CSP
