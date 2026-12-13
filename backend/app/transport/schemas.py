"""API 回應形狀（contracts/openapi.yaml；JSON 為 camelCase，Python 為 snake_case）。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.application.geometry_service import Geometry
from app.application.master_data_service import MasterData
from app.application.status_service import HighwayStatus
from app.domain.models import Category, Direction, Event, HighwayId, Level, OtherMessage

ErrorCode = Literal["INVALID_ARGUMENT", "RATE_LIMITED", "UPSTREAM_UNAVAILABLE", "NOT_FOUND", "INTERNAL"]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=True)


class InterchangeOut(ApiModel):
    name: str
    km: float


class KmRangeOut(ApiModel):
    from_km: float
    to_km: float


class HighwayOut(ApiModel):
    id: HighwayId
    label: str
    short_label: str
    directions: list[Direction]
    inc_direction: Direction
    min_km: float
    max_km: float
    interchanges: list[InterchangeOut]
    elevated_ranges: list[KmRangeOut]


class HighwaysResponse(ApiModel):
    generated_at: datetime
    highways: list[HighwayOut]

    @classmethod
    def of(cls, md: MasterData) -> HighwaysResponse:
        return cls(generated_at=md.generated_at, highways=[
            HighwayOut(
                id=h.id, label=h.label, short_label=h.short_label, directions=list(h.directions),
                inc_direction=h.inc_direction, min_km=h.min_km, max_km=h.max_km,
                interchanges=[InterchangeOut(name=n, km=k) for n, k in h.interchanges],
                elevated_ranges=[KmRangeOut(from_km=a, to_km=b) for a, b in h.elevated_ranges],
            )
            for h in md.highways
        ])


class PolylineOut(ApiModel):
    highway: HighwayId
    direction: Direction
    elevated: bool
    points: list[tuple[float, float, float]]


class GeometryResponse(ApiModel):
    generated_at: datetime
    lines: list[PolylineOut]

    @classmethod
    def of(cls, g: Geometry) -> GeometryResponse:
        return cls(generated_at=g.generated_at, lines=[
            PolylineOut(highway=ln.highway, direction=ln.direction, elevated=ln.elevated, points=list(ln.points))
            for ln in g.lines
        ])


class SourceOut(ApiModel):
    board_id: str
    board_direction: Direction | None
    board_level: Level
    board_km: float
    text: str


class EventSegmentOut(ApiModel):
    km_from: float
    km_to: float
    near_from: str | None
    near_to: str | None


class EventOut(ApiModel):
    id: str
    category: Category
    highway: HighwayId
    direction: Direction | None
    level: Level
    km_from: float
    km_to: float
    near_from: str | None
    near_to: str | None
    segments: list[EventSegmentOut] = Field(min_length=1)
    summary: str
    sources: list[SourceOut] = Field(min_length=1)

    @classmethod
    def of(cls, e: Event) -> EventOut:
        return cls(
            id=e.id, category=e.category, highway=e.highway, direction=e.direction, level=e.level,
            km_from=e.km_from, km_to=e.km_to, near_from=e.near_from, near_to=e.near_to,
            segments=[EventSegmentOut(km_from=sg.km_from, km_to=sg.km_to, near_from=sg.near_from, near_to=sg.near_to)
                      for sg in e.segments],
            summary=e.summary,
            sources=[SourceOut(board_id=s.board_id, board_direction=s.board_direction, board_level=s.board_level,
                               board_km=s.board_km, text=s.text) for s in e.sources],
        )


class BoardMessageOut(ApiModel):
    board_id: str
    direction: Direction | None
    level: Level
    km: float
    text: str
    category: Category
    event_id: str | None

    @classmethod
    def of(cls, m: OtherMessage) -> BoardMessageOut:
        return cls(board_id=m.board_id, direction=m.direction, level=m.level, km=m.km, text=m.text,
                   category=m.category, event_id=m.event_id)


class StatusResponse(ApiModel):
    highway: HighwayId
    data_time: datetime
    stale_from_cache: bool
    events: list[EventOut]
    messages: list[BoardMessageOut]

    @classmethod
    def of(cls, st: HighwayStatus) -> StatusResponse:
        s = st.snapshot
        return cls(highway=st.highway, data_time=s.data_time, stale_from_cache=s.stale_from_cache,
                   events=[EventOut.of(e) for e in s.events], messages=[BoardMessageOut.of(m) for m in s.messages])


class UpstreamOut(ApiModel):
    cached: bool
    age_sec: int | None
    last_error: str | None = None


class HealthResponse(ApiModel):
    status: Literal["ok"] = "ok"
    upstream: dict[str, UpstreamOut]


class ErrorResponse(ApiModel):
    code: ErrorCode
    message: str
    details: dict[str, Any] = Field(default_factory=dict)
