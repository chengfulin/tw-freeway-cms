"""/api/v1 四端點（contracts/openapi.yaml）與 SPA 靜態檔（STATIC_DIR、history mode fallback）。

- API 不接收任何座標參數（FR-007、research R-5）。
- X-Fixture-Scenario（測試專用，非公開契約）：只在 APP_ENV=test 且 TDX_MODE=fixture 時讀取並傳入，
  其他環境一律忽略；以 Request 讀取，不出現在自動產生的 OpenAPI。允許值為 fixture 情境清單
  （FakeTdxTransport.scenarios，v7：A、B、D、H、I、J、K），其餘值視同未帶 header。
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi import Path as PathParam
from fastapi.responses import FileResponse, JSONResponse, Response

from app.application.datasets import Datasets
from app.application.geometry_service import GeometryService
from app.application.master_data_service import MasterDataService
from app.application.status_service import StatusService
from app.domain.models import HighwayId
from app.transport.errors import ApiError
from app.transport.schemas import GeometryResponse, HealthResponse, HighwaysResponse, StatusResponse, UpstreamOut

SCENARIO_HEADER = "x-fixture-scenario"
RESERVED_PATHS = {"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}
_RE_HASHED_ASSET = re.compile(r"[-.][A-Za-z0-9_-]{8,}\.(?:js|mjs|css|woff2?|ttf|svg|png|jpe?g|webp|avif|ico|map)$")


@dataclass(frozen=True, slots=True)
class Services:
    datasets: Datasets
    status: StatusService
    master: MasterDataService
    geometry: GeometryService
    scenarios_enabled: bool


def get_services(request: Request) -> Services:
    return request.app.state.services


def fixture_scenario(request: Request, services: Annotated[Services, Depends(get_services)]) -> str | None:
    if not services.scenarios_enabled:
        return None
    value = request.headers.get(SCENARIO_HEADER)
    return services.datasets.normalize_scenario(value.strip().upper() if value else None)


def json_response(model, *, cache_control: str, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse(model.model_dump(mode="json", by_alias=True),
                        headers={"Cache-Control": cache_control, **(headers or {})})


api = APIRouter(prefix="/api/v1")


@api.get("/highways", response_model=HighwaysResponse, operation_id="listHighways")
async def list_highways(services: Annotated[Services, Depends(get_services)]) -> JSONResponse:
    return json_response(HighwaysResponse.of(await services.master.highways()), cache_control="public, max-age=3600")


@api.get("/geometry", response_model=GeometryResponse, operation_id="getGeometry",
         responses={304: {"description": "Not Modified"}})
async def get_geometry(request: Request, services: Annotated[Services, Depends(get_services)]) -> Response:
    body = GeometryResponse.of(await services.geometry.geometry()).model_dump(mode="json", by_alias=True)
    raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    etag = '"' + hashlib.sha1(raw).hexdigest() + '"'
    headers = {"ETag": etag, "Cache-Control": "public, max-age=3600"}
    inm = request.headers.get("if-none-match", "")
    if etag in {t.strip() for t in inm.split(",")} or inm.strip() == "*":
        return Response(status_code=304, headers=headers)
    return Response(raw, media_type="application/json", headers=headers)


@api.get("/highways/{highway}/status", response_model=StatusResponse, operation_id="getHighwayStatus")
async def get_status(highway: Annotated[HighwayId, PathParam()],
                     services: Annotated[Services, Depends(get_services)],
                     scenario: Annotated[str | None, Depends(fixture_scenario)],
                     request: Request) -> JSONResponse:
    body = StatusResponse.of(await services.status.status(highway, scenario))
    # SC-001／research R-9：request log 記資料延遲（秒），供抽查
    request.state.data_age_sec = round((datetime.now(UTC) - body.data_time).total_seconds(), 1)
    return json_response(body, cache_control="no-store")


@api.get("/health", response_model=HealthResponse, operation_id="health")
async def health(services: Annotated[Services, Depends(get_services)]) -> JSONResponse:
    upstream = {k: UpstreamOut(cached=v["cached"], age_sec=v["ageSec"], last_error=v["lastError"])
                for k, v in services.datasets.upstream_status().items()}
    return json_response(HealthResponse(upstream=upstream), cache_control="no-store")


@api.api_route("/{rest:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
async def api_not_found(rest: str) -> None:  # noqa: ARG001
    raise ApiError(404, "NOT_FOUND", "找不到資源")


# ---------- SPA 靜態檔 ----------

def spa_router(static_dir: Path) -> APIRouter:
    router = APIRouter(include_in_schema=False)
    root = static_dir.resolve()

    def file_headers(path: Path) -> dict[str, str]:
        if path.name == "index.html":
            return {"Cache-Control": "no-cache"}
        if _RE_HASHED_ASSET.search(path.name):
            return {"Cache-Control": "public, max-age=31536000, immutable"}
        return {"Cache-Control": "no-cache"}

    @router.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    async def spa(full_path: str) -> Response:
        path = "/" + full_path
        if path in RESERVED_PATHS or path == "/api" or path.startswith("/api/"):
            raise ApiError(404, "NOT_FOUND", "找不到資源")
        index = root / "index.html"
        try:
            candidate = (root / full_path).resolve() if full_path else index
        except (ValueError, OSError):  # 例：路徑含 NUL
            raise ApiError(404, "NOT_FOUND", "找不到資源") from None
        if candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate, headers=file_headers(candidate))
        if Path(full_path).suffix and not full_path.endswith(".html"):
            raise ApiError(404, "NOT_FOUND", "找不到資源")  # 缺檔的資產不回 index.html
        if index.is_file():
            return FileResponse(index, headers=file_headers(index))
        raise ApiError(404, "NOT_FOUND", "找不到資源")

    return router
