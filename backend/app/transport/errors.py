"""統一錯誤格式 {code, message, details}（§API-6、contracts/openapi.yaml Error）。"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.application.cached_dataset import UpstreamUnavailable
from app.transport.schemas import ErrorCode, ErrorResponse
from app.transport.security_headers import security_headers

log = logging.getLogger("app.transport")


class ApiError(Exception):
    def __init__(self, status: int, code: ErrorCode, message: str, details: dict[str, Any] | None = None,
                 headers: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.details = details or {}
        self.headers = headers or {}


def error_response(status: int, code: ErrorCode, message: str, details: dict[str, Any] | None = None,
                   headers: dict[str, str] | None = None) -> JSONResponse:
    body = ErrorResponse(code=code, message=message, details=details or {}).model_dump(by_alias=True)
    return JSONResponse(body, status_code=status, headers={"Cache-Control": "no-store", **(headers or {})})


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status, exc.code, exc.message, exc.details, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [".".join(str(p) for p in err.get("loc", ())[1:]) for err in exc.errors()]
        return error_response(400, "INVALID_ARGUMENT", "參數不合法", {"fields": fields})

    @app.exception_handler(UpstreamUnavailable)
    async def _upstream(_: Request, exc: UpstreamUnavailable) -> JSONResponse:
        return error_response(503, "UPSTREAM_UNAVAILABLE", "目前無法取得路況資料", {"dataset": exc.dataset})

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 404:
            return error_response(404, "NOT_FOUND", "找不到資源")
        if exc.status_code == 405:
            return error_response(405, "INVALID_ARGUMENT", "不支援的方法")
        return error_response(exc.status_code, "INTERNAL", "伺服器錯誤")

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, exc: Exception) -> JSONResponse:
        log.error("未預期錯誤", extra={"fields": {"event": "unhandled_error", "exception": type(exc).__name__}})
        resp = error_response(500, "INTERNAL", "伺服器錯誤")
        # 未預期例外由最外層 ServerErrorMiddleware 處理，不經 SecurityHeadersMiddleware，於此補上安全標頭
        settings = getattr(request.app.state, "settings", None)
        resp.headers.update(security_headers(getattr(settings, "csp_extra_sources", "")))
        return resp
