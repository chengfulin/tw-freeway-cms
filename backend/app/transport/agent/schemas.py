"""agent 群組（/api/agent/v1）的回應形狀（specs/008-conditions-api/contracts/openapi.yaml；FR-018、FR-020）。

JSON 為 camelCase（kmFrom、kmTo、boardKm、placeKm、aboutRoad），Python 為 snake_case。與 web 群組的
transport/schemas.py 互不 import 對方的類別（research R-1）。body 產生函式由路由與差分測試共用。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.application.conditions_service import ConditionsResult
from app.application.places_service import PlacesResult
from app.domain.conditions import RoadMessage, SegmentEvent
from app.domain.models import Category, Direction, HighwayId, Level

# 授權條款要求標示的資料來源（conditions 放 data.source，places 放頂層 source）
DATA_SOURCE: Literal["交通部運輸資料流通服務平臺（TDX）"] = "交通部運輸資料流通服務平臺（TDX）"

AgentErrorCode = Literal["INVALID_ARGUMENT", "RATE_LIMITED", "UPSTREAM_UNAVAILABLE", "NOT_FOUND", "INTERNAL",
                         "HIGHWAY_REQUIRED", "PLACE_NOT_FOUND", "PLACE_AMBIGUOUS", "KM_OUT_OF_RANGE"]


class AgentModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=True)


# ---------- GET /conditions ----------

class QueryOut(AgentModel):
    highway: HighwayId
    directions: list[Direction] = Field(min_length=1, max_length=2)
    km: tuple[float, float]
    near: list[str] = Field(min_length=1, max_length=2)


class DataOut(AgentModel):
    time: datetime
    stale: bool
    source: Literal["交通部運輸資料流通服務平臺（TDX）"] = DATA_SOURCE


class ConditionEventOut(AgentModel):
    category: Category
    direction: Direction | None
    level: Level
    km_from: float
    km_to: float
    near: list[str] = Field(min_length=1, max_length=2)
    boards: int = Field(ge=1)
    texts: list[str] = Field(min_length=1, max_length=5)


class ConditionMessageOut(AgentModel):
    category: Category
    direction: Direction | None
    text: str
    board_km: list[float] = Field(min_length=1)
    place_km: float | None
    about_road: str | None


class ConditionsResponse(AgentModel):
    query: QueryOut
    data: DataOut
    events: list[ConditionEventOut]
    messages: list[ConditionMessageOut]


def event_out(e: SegmentEvent) -> ConditionEventOut:
    return ConditionEventOut(category=e.category, direction=e.direction, level=e.level, km_from=e.km_from,
                             km_to=e.km_to, near=list(e.near), boards=e.boards, texts=list(e.texts))


def message_out(m: RoadMessage) -> ConditionMessageOut:
    return ConditionMessageOut(category=m.category, direction=m.direction, text=m.text, board_km=list(m.board_km),
                               place_km=m.place_km, about_road=m.about_road)


def conditions_body(result: ConditionsResult) -> dict[str, Any]:
    """ConditionsResult → 契約 ConditionsResponse 的 JSON 物件（camelCase；data.time 為 ISO 8601 含 +08:00）。

    路由與差分測試（tests/differential/test_agent_vs_skill.py）共用此函式。"""
    q = result.query
    return ConditionsResponse(
        query=QueryOut(highway=q.highway, directions=list(q.directions), km=(q.lo, q.hi), near=list(result.near)),
        data=DataOut(time=result.data_time, stale=result.stale),
        events=[event_out(e) for e in result.events],
        messages=[message_out(m) for m in result.messages],
    ).model_dump(by_alias=True, mode="json")


# ---------- GET /places ----------

class PlaceOut(AgentModel):
    highway: HighwayId
    name: str
    km: float


class PlacesResponse(AgentModel):
    places: list[PlaceOut]
    source: Literal["交通部運輸資料流通服務平臺（TDX）"] = DATA_SOURCE


def places_body(result: PlacesResult) -> dict[str, Any]:
    """PlacesResult → 契約 PlacesResponse 的 JSON 物件（places 與頂層 source）。

    路由與差分測試（tests/differential/test_agent_vs_skill.py）共用此函式。"""
    return PlacesResponse(
        places=[PlaceOut(highway=p.highway, name=p.name, km=p.km) for p in result.places],
    ).model_dump(by_alias=True, mode="json")


# ---------- 錯誤（契約 Error／ArgumentError）----------

class AgentErrorResponse(AgentModel):
    code: AgentErrorCode
    message: str
    details: dict[str, Any] = Field(default_factory=dict)
