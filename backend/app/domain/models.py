"""領域型別（data-model §1、§2；移植自舊 freeway_cms.py 的 dict 形狀）。

純資料結構，不依賴框架；API 形狀（camelCase）由 transport 層轉換。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

HighwayId = Literal["1", "2", "3", "5"]  # FR-001：其他國道與支線不收
Direction = Literal["N", "S", "E", "W"]
Level = Literal["surface", "elevated"] | None  # 只有國 1 汐止–楊梅段有值（FR-003）
Category = Literal["accident", "obstacle", "congestion", "work", "weather"]
PlaceKind = Literal["exit", "entrance", "both"]  # 單一出入口的種類：出口／入口／出入口（004 CR-01）
# 層別來源（006 CR-03 R-04）：text＝原文寫明、board＝看板靜態高架旗標推定、none＝未判出層別
LevelSource = Literal["text", "board", "none"]
MessageCategory = Literal["accident", "obstacle", "congestion", "work", "weather", "travel_time", "advisory"]

HIGHWAYS: tuple[HighwayId, ...] = ("1", "2", "3", "5")
# FR-010 顯示順序 CATS；travel_time、advisory 為內部分類，不出 API（FR-004、D-6）
EVENT_CATEGORIES: tuple[Category, ...] = ("accident", "obstacle", "congestion", "work", "weather")
MESSAGE_CATEGORIES: tuple[MessageCategory, ...] = (*EVENT_CATEGORIES, "travel_time", "advisory")

# 里程遞增方向：南北向國道由北往南、東西向由西往東（移植舊檔）
INC_DIR: dict[str, Direction] = {"1": "S", "2": "E", "3": "S", "5": "S"}
DEC_DIR: dict[str, Direction] = {"1": "N", "2": "W", "3": "N", "5": "N"}
DIR_ZH: dict[str, str] = {"N": "北向", "S": "南向", "E": "東向", "W": "西向"}
ZH_DIR: dict[str, Direction] = {"北": "N", "南": "S", "東": "E", "西": "W"}


@dataclass(frozen=True, slots=True)
class Board:
    """CMS 看板（CMS 靜態）。"""

    id: str
    highway: HighwayId
    elevated: bool
    direction: Direction | None
    km: float
    mainline: bool
    lat: float = 0.0
    lon: float = 0.0
    section: str = ""

    @property
    def level(self) -> Level:
        return "elevated" if self.elevated else None


@dataclass(frozen=True, slots=True)
class Where:
    """interpret() 的判讀位置；判讀不出的欄位為 None。"""

    highway: HighwayId | None  # None＝別條路或判不出
    road_label: str
    level: Level
    direction: Direction | None
    km_from: float | None
    km_to: float | None
    place: str | None
    place_only: bool = False  # 只命中單一出入口（D-5 d）
    place_kind: PlaceKind | None = None  # 只命中單一出入口時的種類；單字「出」「入」為 None（004 R-01）
    other_highway: bool = False  # 內容講別條國道或國道支線（D-5 e）
    level_source: LevelSource = "none"  # 層別來源（006 R-04）；不出 API
    road_in_text: bool = False  # 原文寫了道路（國／台／快 N）；看板高架旗標只套用於未寫者（006 R-04）


@dataclass(frozen=True, slots=True)
class BoardMessage:
    """看板訊息（CMS 即時）；where 只對五類判讀（D-5 c）。"""

    board: Board
    text: str
    category: MessageCategory
    where: Where | None = None


@dataclass(frozen=True, slots=True)
class Source:
    """事件來源看板與原文；不含 boardHighway（恆等於 Event.highway）。"""

    board_id: str
    board_direction: Direction | None
    board_level: Level
    board_km: float
    text: str


@dataclass(frozen=True, slots=True)
class Segment:
    """事件的一段里程（002 R-07）：組內看板範圍重疊或相接者併為一段；段間無回報路段不屬事件。"""

    km_from: float  # 依行進方向排序（同 Event）
    km_to: float
    near_from: str | None
    near_to: str | None


@dataclass(frozen=True, slots=True)
class Event:
    id: str
    category: Category
    highway: HighwayId
    direction: Direction | None
    level: Level
    km_from: float  # 整體起迄，依行進方向排序：北／西向遞減，南／東向與雙向遞增（D-5 k）
    km_to: float
    near_from: str | None
    near_to: str | None
    summary: str
    sources: tuple[Source, ...]
    segments: tuple[Segment, ...]  # 002 R-07：依行進方向；單段時與整體起迄相同
    text: str  # 代表原文（範圍最長者），summary 由此產生；不出 API
    place: str | None = None  # 「甲至乙」命中時的地名；不出 API


@dataclass(frozen=True, slots=True)
class OtherMessage:
    """其他看板訊息／已通過候選：只出五類且非別條國道（FR-006、D-6）。"""

    board_id: str
    highway: HighwayId
    direction: Direction | None
    level: Level
    km: float
    text: str
    category: Category
    event_id: str | None


@dataclass(frozen=True, slots=True)
class Polyline:
    highway: HighwayId
    elevated: bool
    direction: Direction
    points: tuple[tuple[float, float, float], ...]  # (km, lat, lon)，依 km 升冪


@dataclass(frozen=True, slots=True)
class LiveSnapshot:
    data_time: datetime  # Asia/Taipei
    fetched_at: datetime
    stale_from_cache: bool
    events: tuple[Event, ...]
    messages: tuple[OtherMessage, ...]


# ---------- 原始紀錄（adapter → domain 的最小輸入；欄位為 TDX 原字串）----------

@dataclass(frozen=True, slots=True)
class SectionRecord:
    """TDX Section 一筆：交流道主資料的來源。"""

    road_id: str
    road_name: str
    start_name: str
    end_name: str
    start_mile: str | None
    end_mile: str | None


@dataclass(frozen=True, slots=True)
class VdRecord:
    """TDX VD 靜態一筆：折線錨點的來源。"""

    vdid: str
    road_id: str
    road_name: str
    location_mile: str | None
    lat: float | None
    lon: float | None
