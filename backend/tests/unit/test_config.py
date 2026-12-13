"""T024：設定載入與驗證（quickstart §2、§CP-3、§DEP-2）。"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.config import REPO_ROOT, Settings, load_settings

ENV_NAMES = (
    "APP_ENV", "TDX_CLIENT_ID", "TDX_CLIENT_SECRET", "TDX_BASE_URL", "TDX_AUTH_URL", "TDX_MODE",
    "TDX_HTTP_TIMEOUT_SEC", "TDX_RETRY_BACKOFF_SEC", "LIVE_TTL_SEC", "STATIC_TTL_SEC", "RATE_LIMIT_PER_MINUTE",
    "STATIC_DIR", "CSP_EXTRA_SOURCES", "LOG_LEVEL", "PORT",
)
SECRET_ID = "cid-SHOULD-NOT-LEAK-123"
SECRET_KEY = "csecret-SHOULD-NOT-LEAK-456"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


def test_missing_app_env_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TDX_MODE", "fixture")
    with pytest.raises(ValidationError):
        load_settings()


def test_production_requires_tdx_credentials(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(ValidationError, match="TDX_CLIENT_ID"):
        load_settings()
    monkeypatch.setenv("TDX_CLIENT_ID", SECRET_ID)
    with pytest.raises(ValidationError, match="TDX_CLIENT_SECRET"):
        load_settings()
    monkeypatch.setenv("TDX_CLIENT_SECRET", SECRET_KEY)
    assert load_settings().app_env == "production"


def test_empty_credentials_count_as_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("TDX_CLIENT_ID", "")
    monkeypatch.setenv("TDX_CLIENT_SECRET", "")
    with pytest.raises(ValidationError):
        load_settings()


def test_fixture_mode_rejected_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("TDX_MODE", "fixture")
    monkeypatch.setenv("TDX_CLIENT_ID", SECRET_ID)
    monkeypatch.setenv("TDX_CLIENT_SECRET", SECRET_KEY)
    with pytest.raises(ValidationError, match="fixture"):
        load_settings()


@pytest.mark.parametrize("env", ["development", "test"])
def test_fixture_mode_without_credentials_ok_outside_production(monkeypatch: pytest.MonkeyPatch, env: str) -> None:
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("TDX_MODE", "fixture")
    s = load_settings()
    assert s.tdx_mode == "fixture"
    assert s.tdx_client_id is None


def test_invalid_enum_values_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "staging")
    monkeypatch.setenv("TDX_MODE", "fixture")
    with pytest.raises(ValidationError):
        load_settings()


def test_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("TDX_MODE", "fixture")
    s = load_settings()
    assert s.live_ttl_sec == 60
    assert s.static_ttl_sec == 86400
    assert s.rate_limit_per_minute == 120
    assert s.trusted_proxy_hops == 0  # §DEP-7：預設不信任 X-Forwarded-For
    assert s.tdx_http_timeout_sec == 10
    assert s.tdx_retry_backoff_sec == 20
    assert s.static_dir == "frontend/dist"
    assert s.static_path == REPO_ROOT / "frontend" / "dist"
    assert s.port == 8080
    assert s.tdx_base_url == "https://tdx.transportdata.tw/api/basic"
    assert s.tdx_auth_url.startswith("https://tdx.transportdata.tw/auth/")
    assert s.csp_extra_sources == ""
    assert s.log_level == "INFO"


def test_tdx_mode_defaults_to_live(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("TDX_CLIENT_ID", SECRET_ID)
    monkeypatch.setenv("TDX_CLIENT_SECRET", SECRET_KEY)
    assert load_settings().tdx_mode == "live"


def test_overrides_from_env(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("TDX_MODE", "fixture")
    monkeypatch.setenv("TDX_HTTP_TIMEOUT_SEC", "3.5")
    monkeypatch.setenv("TDX_RETRY_BACKOFF_SEC", "7")
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "5")
    monkeypatch.setenv("STATIC_DIR", str(tmp_path))
    monkeypatch.setenv("PORT", "9000")
    s = load_settings()
    assert (s.tdx_http_timeout_sec, s.tdx_retry_backoff_sec, s.rate_limit_per_minute, s.port) == (3.5, 7, 5, 9000)
    assert s.static_path == tmp_path


def test_repr_and_dump_do_not_contain_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("TDX_CLIENT_ID", SECRET_ID)
    monkeypatch.setenv("TDX_CLIENT_SECRET", SECRET_KEY)
    s = load_settings()
    for rendered in (repr(s), str(s), s.model_dump_json(), str(s.model_dump())):
        assert SECRET_ID not in rendered
        assert SECRET_KEY not in rendered
    assert sorted(s.secret_values()) == sorted([SECRET_ID, SECRET_KEY])


def test_scenario_header_only_in_test_fixture() -> None:
    assert Settings(app_env="test", tdx_mode="fixture").fixture_scenarios_enabled
    assert not Settings(app_env="development", tdx_mode="fixture").fixture_scenarios_enabled
    assert not Settings(app_env="test", tdx_mode="live", tdx_client_id="a", tdx_client_secret="b",
                        ).fixture_scenarios_enabled


def test_docs_only_in_development() -> None:
    assert Settings(app_env="development", tdx_mode="fixture").docs_enabled
    assert not Settings(app_env="test", tdx_mode="fixture").docs_enabled


def test_trusted_proxy_hops_from_env_and_non_negative(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("TDX_MODE", "fixture")
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    assert Settings().trusted_proxy_hops == 1
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "-1")
    with pytest.raises(ValidationError):
        Settings()
