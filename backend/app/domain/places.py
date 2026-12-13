"""交流道主資料（FR-002；移植舊 load_places／near_places）。"""

from __future__ import annotations

import re
from collections.abc import Iterable

from app.domain.mileage import parse_mile, road_of
from app.domain.models import HIGHWAYS, SectionRecord

_RE_NOT_INTERCHANGE = re.compile(r"轉接道|高架")
# 起迄選單排除的非出入口點（spec 偏離 D-14）：服務區、休息站、轉接道／轉接一二…、高公局、「高架…端」。
# 保留「XX系統」、國道端點（基隆端、高雄端、大鵬灣端…）與「坪林交控」。作用於選單輸出與 near_places
# （事件位置標示，spec 偏離 D-16）；看板判讀仍用全量 places（SC-005）。
_RE_NOT_MENU_STOP = re.compile(r"服務區|休息站|轉接|高公局|^高架.*端$")


def is_menu_interchange(name: str) -> bool:
    """交流道名稱是否列入起迄選單（D-14）。"""
    return not _RE_NOT_MENU_STOP.search(name.strip())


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
    """里程起迄各自最近的交流道 (nearFrom, nearTo)；兩者相同時 nearTo＝None。

    只取起迄選單會列出的交流道（D-16）：服務區、休息站、高公局、轉接道、「高架…端」不取，
    以免同一交流道路段被標成「五股–高公局」。
    """
    names = {n: k for n, k in table.items() if is_menu_interchange(n) and not _RE_NOT_INTERCHANGE.search(n)}
    if not names:
        return None, None
    a, b = (min(names, key=lambda n: abs(names[n] - k)) for k in (km_from, km_to))
    return a, (None if a == b else b)
