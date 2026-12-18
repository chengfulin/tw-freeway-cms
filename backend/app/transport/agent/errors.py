"""agent 群組的參數錯誤回應（FR-015、FR-016）。

QueryError（domain/query.py；transport/agent/params.py 的通用檢查也拋它）→ 400 {code, message, details}，
以 AgentErrorResponse 序列化，帶 Cache-Control: no-store。404、405、429、503 與未預期錯誤沿用
transport/errors.py 的共用 handler（外框相同）；全域 RequestValidationError handler 不改。
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.domain.query import QueryError
from app.transport.agent.schemas import AgentErrorResponse


def query_error_response(exc: QueryError) -> JSONResponse:
    body = AgentErrorResponse(code=exc.code, message=exc.message, details=exc.details).model_dump(by_alias=True)
    return JSONResponse(body, status_code=400, headers={"Cache-Control": "no-store"})


def install_agent_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(QueryError)
    async def _query_error(_: Request, exc: QueryError) -> JSONResponse:
        return query_error_response(exc)
