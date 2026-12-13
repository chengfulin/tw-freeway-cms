"""環境設定（quickstart §2、§CP-3、§DEP-2）。

全部設定只從環境變數讀取；啟動時驗證必要設定，缺漏或組合不合法即拋 ValidationError（啟動失敗）。
機密以 SecretStr 保存，repr／str 不含原值（§CP-2、FR-007）。
業務常數（150 m、10 分鐘…）不屬環境設定，不在此列。
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]

DEFAULT_TDX_BASE_URL = "https://tdx.transportdata.tw/api/basic"
DEFAULT_TDX_AUTH_URL = "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token"

AppEnv = Literal["development", "test", "production"]
TdxMode = Literal["live", "fixture"]


class Settings(BaseSettings):
    """環境變數名稱為欄位名大寫（APP_ENV、TDX_CLIENT_ID…）。不自動讀 .env 檔（由 compose／shell 注入）。"""

    model_config = SettingsConfigDict(case_sensitive=False, extra="ignore", frozen=True)

    app_env: AppEnv
    tdx_client_id: SecretStr | None = None
    tdx_client_secret: SecretStr | None = None
    tdx_base_url: str = DEFAULT_TDX_BASE_URL
    tdx_auth_url: str = DEFAULT_TDX_AUTH_URL
    tdx_mode: TdxMode = "live"
    tdx_http_timeout_sec: float = Field(default=10, gt=0)
    tdx_retry_backoff_sec: float = Field(default=20, ge=0)
    live_ttl_sec: int = Field(default=60, gt=0)
    static_ttl_sec: int = Field(default=86400, gt=0)
    rate_limit_per_minute: int = Field(default=120, gt=0)
    # §DEP-7：前方可信代理層數（每層於 X-Forwarded-For 尾端附加一段）。0＝不信任 XFF、用連線 IP（compose 直連）；
    # Cloud Run 直接對外為 1；外部 HTTPS LB → Cloud Run 為 2。
    trusted_proxy_hops: int = Field(default=0, ge=0)
    static_dir: str = "frontend/dist"
    csp_extra_sources: str = ""
    log_level: str = "INFO"
    port: int = Field(default=8080, gt=0, lt=65536)

    @model_validator(mode="after")
    def _check_combination(self) -> Settings:
        if self.tdx_mode == "fixture" and self.app_env == "production":
            raise ValueError("TDX_MODE=fixture 不可用於 APP_ENV=production")
        if self.tdx_mode == "live":
            missing = [name for name, v in (("TDX_CLIENT_ID", self.tdx_client_id),
                                            ("TDX_CLIENT_SECRET", self.tdx_client_secret))
                       if v is None or not v.get_secret_value()]
            if missing:
                raise ValueError(f"TDX_MODE=live 需設定環境變數：{', '.join(missing)}")
        return self

    @property
    def static_path(self) -> Path:
        """STATIC_DIR；相對路徑以 repo 根為基準（預設 frontend/dist）。"""
        p = Path(self.static_dir)
        return p if p.is_absolute() else REPO_ROOT / p

    @property
    def docs_enabled(self) -> bool:
        return self.app_env == "development"

    @property
    def fixture_scenarios_enabled(self) -> bool:
        """X-Fixture-Scenario 只在 APP_ENV=test 且 TDX_MODE=fixture 生效（research R-11）。"""
        return self.app_env == "test" and self.tdx_mode == "fixture"

    def secret_values(self) -> list[str]:
        """供 log 遮罩：非空的機密原值。"""
        return [s.get_secret_value() for s in (self.tdx_client_id, self.tdx_client_secret)
                if s is not None and s.get_secret_value()]


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # 由環境變數填值
