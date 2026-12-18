"""交流道主資料（FR-002；移植舊 load_places／near_places）。"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable, Sequence

from app.domain.mileage import parse_mile, road_of
from app.domain.models import HIGHWAYS, SectionRecord

_RE_NOT_INTERCHANGE = re.compile(r"轉接道|高架")
# 起迄選單排除的非出入口點（spec 偏離 D-14）：服務區、休息站、轉接道／轉接一二…、高公局、「高架…端」。
# 保留「XX系統」、國道端點（基隆端、高雄端、大鵬灣端…）與「坪林交控」。作用於選單輸出與 near_places
# （事件位置標示，002 CR-02）；看板判讀仍用全量 places（SC-005）。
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


def menu_stops(table: dict[str, float]) -> list[tuple[str, float]]:
    """事件位置用的交流道（起迄選單交流道，另排除名稱含「轉接道」「高架」者），依里程遞增（同里程依名稱）。"""
    return sorted(((n, k) for n, k in table.items() if is_menu_interchange(n) and not _RE_NOT_INTERCHANGE.search(n)),
                  key=lambda x: (x[1], x[0]))


def near_places(table: dict[str, float], km_from: float, km_to: float) -> tuple[str | None, str | None]:
    """里程起迄各自最近的交流道 (nearFrom, nearTo)；兩者相同時 nearTo＝None。

    只取 menu_stops（002 CR-02）：服務區、休息站、高公局、轉接道、「高架…端」不取，
    以免同一交流道路段被標成「五股–高公局」。
    """
    names = dict(menu_stops(table))
    if not names:
        return None, None
    a, b = (min(names, key=lambda n: abs(names[n] - k)) for k in (km_from, km_to))
    return a, (None if a == b else b)


# ---------- 交流道區間（002 CR-03）----------
# stops 為 menu_stops 結果（k_0 < … < k_{n-1}）。區間 i（0..n）＝ (k_{i-1}, k_i)，k_{-1}＝−∞、k_n＝+∞：
# 區間 0 與 n 為國道端點外的邊界區間。

def sections_of(stops: Sequence[tuple[str, float]], lo: float, hi: float) -> frozenset[int]:
    """里程 [lo, hi] 涵蓋的交流道區間。範圍只算與 (lo, hi) 有正長度重疊的區間（端點恰在交流道上不跨到另一側）；
    單點（lo＝hi）恰在交流道上時同屬兩側區間。"""
    lo, hi = sorted((lo, hi))
    kms = [k for _, k in stops]
    bounds = [-math.inf, *kms, math.inf]
    if lo == hi:
        return frozenset(i for i in range(len(kms) + 1) if bounds[i] <= lo <= bounds[i + 1])
    return frozenset(i for i in range(len(kms) + 1) if bounds[i] < hi and bounds[i + 1] > lo)


def section_label(stops: Sequence[tuple[str, float]], i: int) -> str:
    """區間 i 的識別字串「前交流道~後交流道」，邊界以 ^／$ 表示；用名稱而非序號，TDX 增減交流道時不位移。"""
    prev = stops[i - 1][0] if i > 0 else "^"
    nxt = stops[i][0] if i < len(stops) else "$"
    return f"{prev}~{nxt}"


def near_names(table: dict[str, float], km_from: float, km_to: float) -> tuple[str, ...]:
    """near_places 的結果去掉 None：起迄各自最近的交流道，相同時 1 個（008 FR-008、FR-010）。"""
    return tuple(n for n in near_places(table, km_from, km_to) if n is not None)


# ---------- 008 地點互查（FR-019）----------

_RE_TRAILING_INTERCHANGE = re.compile(r"交流道$")


def normalize_name(text: str) -> str:
    """名稱比對前的共同正規化：去頭尾空白、「臺」視同「台」（FR-004、FR-019）。去尾規則兩者不同，由呼叫端處理。"""
    return text.strip().replace("臺", "台")


def _place_order(highway: str, name: str, km: float) -> tuple[int, float, str]:
    return HIGHWAYS.index(highway), km, name


def find_places(places: dict[str, dict[str, float]], text: str,
                highway: str | None = None) -> list[tuple[str, str, float]]:
    """FR-019 以名稱查地點 → [(國道, 名稱, 里程)]，依國道、里程、名稱排序。

    正規化後只去掉結尾「交流道」（不去「端」；FR-004 的去尾規則見 match_place），
    列出名稱包含該文字的全部地點，含服務區與轉接道；highway 有值時只查該國道。去尾後沒有可比對的文字（如
    「交流道」）視為沒有符合。"""
    core = _RE_TRAILING_INTERCHANGE.sub("", normalize_name(text))
    roads = [highway] if highway is not None else list(HIGHWAYS)
    hits = [(h, n, k) for h in roads for n, k in places.get(h, {}).items() if core and core in n]
    return sorted(hits, key=lambda p: _place_order(*p))


def places_around(stops: Sequence[tuple[str, float]], highway: str, km: float) -> list[tuple[str, str, float]]:
    """FR-019 以國道＋里程查前後交流道 → [(國道, 名稱, 里程)]，依里程遞增。

    stops 為該國道的 menu_stops（已排除服務區、休息站、轉接、高公局、高架，依里程遞增）；取里程 ≤ km 的最後一個
    與 > km 的第一個，某一側沒有時只列另一個。"""
    before = [s for s in stops if s[1] <= km]
    after = [s for s in stops if s[1] > km]
    return [(highway, n, k) for n, k in (*before[-1:], *after[:1])]


def highway_range(places: dict[str, dict[str, float]], highway: str) -> tuple[float, float]:
    """008 research R-15：國道里程範圍＝該國道全部地點（含服務區、轉接道等不列入選單者）里程的最小、最大值。

    與 /api/v1/highways 的 minKm／maxKm 同一定義；國道沒有任何地點時為 (0.0, 0.0)。"""
    kms = places.get(highway, {}).values()
    return min(kms, default=0.0), max(kms, default=0.0)
