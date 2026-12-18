"""FastAPI app 組裝（plan「Project Structure」、research R-4、R-9、R-10）。

- 依 TDX_MODE 注入 TdxClient（live）或 FakeTdxTransport（fixture；production 由設定驗證拒絕）。
- lifespan：背景預熱快取（不阻塞就緒），關閉時釋放 HTTP 連線。
- 中介層由外而內：安全標頭 → request log → 速率限制（只計 /api/）。
- 008 agent 群組（/api/agent/v1）：ConditionsService、PlacesService 放 app.state.agent_services，與 web 共用 Datasets；
  路由掛在 SPA router 之前；限流規則表 /api/agent/ 與 /api/ 指向同一個 limiter（兩群合計，FR-021）。
- /docs、/redoc、/openapi.json 只在 APP_ENV=development 開啟。
- 非 /api 路徑回 STATIC_DIR 的檔案或 index.html（SPA fallback）。

`uvicorn app.main:app`：模組屬性 app 於第一次存取時才讀環境變數建立（測試可直接呼叫 create_app）。
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import AsyncIterator
from typing import Any

from fastapi import FastAPI
from starlette.middleware.gzip import GZipMiddleware

from app.application.conditions_service import ConditionsService
from app.application.datasets import Datasets
from app.application.geometry_service import GeometryService
from app.application.master_data_service import MasterDataService
from app.application.places_service import PlacesService
from app.application.status_service import StatusService
from app.config import Settings, load_settings
from app.infrastructure.clock import Clock, SystemClock
from app.infrastructure.fake_tdx import FakeTdxTransport
from app.infrastructure.logging import configure_logging
from app.infrastructure.tdx_client import TdxClient, TdxTransport
from app.transport.agent.errors import install_agent_error_handlers
from app.transport.agent.routers import AgentServices, agent_api
from app.transport.errors import install_error_handlers
from app.transport.rate_limit import RateLimitMiddleware, SlidingWindowLimiter
from app.transport.request_log import RequestLogMiddleware
from app.transport.routers import Services, api, spa_router
from app.transport.security_headers import SecurityHeadersMiddleware


def build_transport(settings: Settings, clock: Clock) -> TdxTransport:
    if settings.tdx_mode == "fixture":
        return FakeTdxTransport()
    assert settings.tdx_client_id is not None and settings.tdx_client_secret is not None  # 設定驗證已保證
    return TdxClient(base_url=settings.tdx_base_url, auth_url=settings.tdx_auth_url,
                     client_id=settings.tdx_client_id, client_secret=settings.tdx_client_secret,
                     timeout_sec=settings.tdx_http_timeout_sec, clock=clock)


def create_app(settings: Settings | None = None, *, clock: Clock | None = None,
               transport: TdxTransport | None = None, prewarm: bool = True,
               configure_logs: bool = True) -> FastAPI:
    settings = settings or load_settings()
    clock = clock or SystemClock()
    if configure_logs:
        configure_logging(settings.log_level, settings.secret_values())
    transport = transport or build_transport(settings, clock)
    datasets = Datasets(
        transport, clock=clock, live_ttl_sec=settings.live_ttl_sec, static_ttl_sec=settings.static_ttl_sec,
        backoff_sec=settings.tdx_retry_backoff_sec,
        scenarios=tuple(getattr(transport, "scenarios", ())) if settings.fixture_scenarios_enabled else (),
    )
    services = Services(datasets=datasets, status=StatusService(datasets), master=MasterDataService(datasets),
                        geometry=GeometryService(datasets), scenarios_enabled=settings.fixture_scenarios_enabled)
    agent_services = AgentServices(conditions=ConditionsService(datasets), places=PlacesService(datasets))

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        task = asyncio.create_task(datasets.prewarm()) if prewarm else None
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
            await transport.aclose()

    docs = settings.docs_enabled
    app = FastAPI(
        title="tw-freeway-cms API", version="1.0.0", lifespan=lifespan,
        docs_url="/docs" if docs else None, redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.state.settings = settings
    app.state.services = services
    app.state.agent_services = agent_services
    install_error_handlers(app)
    install_agent_error_handlers(app)
    app.include_router(api)
    app.include_router(agent_api)
    app.include_router(spa_router(settings.static_path))
    # add_middleware 後加者在外層：最外層為安全標頭
    app.add_middleware(GZipMiddleware, minimum_size=1000)  # research R-9：序列化＋gzip
    shared = SlidingWindowLimiter(settings.rate_limit_per_minute)  # 008 FR-021：兩群合計同一個每 IP 限額
    app.add_middleware(RateLimitMiddleware, rules=(("/api/agent/", shared), ("/api/", shared)),
                       trusted_proxy_hops=settings.trusted_proxy_hops)
    app.add_middleware(RequestLogMiddleware)
    app.add_middleware(SecurityHeadersMiddleware, csp_extra_sources=settings.csp_extra_sources)
    return app


def __getattr__(name: str) -> Any:  # PEP 562：uvicorn app.main:app 時才建立
    if name == "app":
        value = create_app()
        globals()["app"] = value
        return value
    raise AttributeError(name)
