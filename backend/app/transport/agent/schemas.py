"""agent 群組（/api/agent/v1）的回應形狀（specs/008-conditions-api/contracts/openapi.yaml；FR-018、FR-020）。

JSON 為 camelCase（kmFrom、kmTo、boardKm、placeKm、aboutRoad），Python 為 snake_case。與 web 群組的
transport/schemas.py 互不 import 對方的類別（research R-1）。body 產生函式由 US1（conditions）、US5（places）加入。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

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


# ---------- GET /places ----------

class PlaceOut(AgentModel):
    highway: HighwayId
    name: str
    km: float


class PlacesResponse(AgentModel):
    places: list[PlaceOut]
    source: Literal["交通部運輸資料流通服務平臺（TDX）"] = DATA_SOURCE


# ---------- 錯誤（契約 Error／ArgumentError）----------

class AgentErrorResponse(AgentModel):
    code: AgentErrorCode
    message: str
    details: dict[str, Any] = Field(default_factory=dict)
