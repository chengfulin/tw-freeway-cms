"""agent 群組 /api/agent/v1 的兩條路由（specs/008-conditions-api/contracts/openapi.yaml；FR-001、FR-018、FR-019）。

- 參數以 Annotated[str | None, Query(alias=…)] 宣告，只為讓開發模式 OpenAPI 列出契約同名參數；實際檢查一律走
  params.py（不認得、重複、空值、過長；FR-007），再交給 domain/query.py。
- 200 以 JSONResponse 輸出並帶 Cache-Control: no-store（FR-016）。
- 不讀 X-Fixture-Scenario（research R-19）：agent 群組一律用未帶情境的即時資料。
- 不 import web 群組的 transport/schemas.py（research R-1）；404、405 等由共用錯誤 handler 處理（外框相同）。

/places 目前只做通用檢查，通過後回 501（尚未實作）。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.application.conditions_service import ConditionsService
from app.application.places_service import PlacesService
from app.transport.agent.params import conditions_args, places_args
from app.transport.agent.schemas import ConditionsResponse, PlacesResponse, conditions_body


@dataclass(frozen=True, slots=True)
class AgentServices:
    """agent 群組的 service 容器（app.state.agent_services）；web 群組的 Services 不變。"""

    conditions: ConditionsService
    places: PlacesService


def get_agent_services(request: Request) -> AgentServices:
    return request.app.state.agent_services


OptStr = str | None

agent_api = APIRouter(prefix="/api/agent/v1")


@agent_api.get("/conditions", response_model=ConditionsResponse, operation_id="getConditions")
async def get_conditions(
    request: Request,
    services: Annotated[AgentServices, Depends(get_agent_services)],
    highway: Annotated[OptStr, Query()] = None,
    from_: Annotated[OptStr, Query(alias="from")] = None,
    to: Annotated[OptStr, Query()] = None,
    at: Annotated[OptStr, Query()] = None,
    radius_km: Annotated[OptStr, Query(alias="radiusKm")] = None,
    direction: Annotated[OptStr, Query()] = None,
) -> JSONResponse:
    result = await services.conditions.conditions(conditions_args(request))
    return JSONResponse(conditions_body(result), headers={"Cache-Control": "no-store"})


@agent_api.get("/places", response_model=PlacesResponse, operation_id="findPlaces")
async def find_places(
    request: Request,
    services: Annotated[AgentServices, Depends(get_agent_services)],
    highway: Annotated[OptStr, Query()] = None,
    name: Annotated[OptStr, Query()] = None,
    km: Annotated[OptStr, Query()] = None,
) -> JSONResponse:
    places_args(request)
    raise HTTPException(501, "尚未實作")  # US5：services.places → body
