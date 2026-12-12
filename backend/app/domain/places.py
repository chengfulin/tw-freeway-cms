"""交流道主資料（FR-002；移植舊 load_places／near_places）。"""

from __future__ import annotations

import re
from collections.abc import Iterable

from app.domain.mileage import parse_mile, road_of
from app.domain.models import HIGHWAYS, SectionRecord

_RE_NOT_INTERCHANGE = re.compile(r"轉接道|高架")


def load_places(sections: Iterable[SectionRecord]) -> dict[str, dict[str, float]]:
    """{國道編號: {交流道／端點名稱: 里程}}：只取平面 Section 的起迄端點，同名取第一個。"""
    places: dict[str, dict[str, float]] = {h: {} for h in HIGHWAYS}
    for s in sections:
        road = road_of(s.road_id, s.road_name)
        if not road or road[1]:
            continue
        for raw_name, mile in ((s.start_name, s.start_mile), (s.end_name, s.end_mile)):
            name = (raw_name or "").strip()
            km = parse_mile(mile)
            if name and km is not None:
                places[road[0]].setdefault(name, km)
    return places


def near_places(table: dict[str, float], km_from: float, km_to: float) -> tuple[str | None, str | None]:
    """里程起迄各自最近的交流道 (nearFrom, nearTo)；兩者相同時 nearTo＝None。名稱含「轉接道」「高架」者不取。"""
    names = {n: k for n, k in table.items() if not _RE_NOT_INTERCHANGE.search(n)}
    if not names:
        return None, None
    a, b = (min(names, key=lambda n: abs(names[n] - k)) for k in (km_from, km_to))
    return a, (None if a == b else b)
