"""折線主資料（FR-030、FR-034；前端座標→里程投影用，research R-5）。"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.application.datasets import Datasets
from app.domain.models import Polyline
from app.infrastructure.tdx_adapters import TAIPEI


@dataclass(frozen=True, slots=True)
class Geometry:
    generated_at: datetime
    lines: tuple[Polyline, ...]


class GeometryService:
    def __init__(self, datasets: Datasets) -> None:
        self._ds = datasets

    async def geometry(self) -> Geometry:
        static = await self._ds.static()
        lines = tuple(sorted(static.lines, key=lambda ln: (ln.highway, ln.elevated, ln.direction)))
        return Geometry(generated_at=static.fetched_at.astimezone(TAIPEI), lines=lines)
