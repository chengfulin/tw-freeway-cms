"""008 agent 群組的查詢參數解析（data-model §1、§2、§3、§4；FR-002～FR-008、FR-019）。

transport（transport/agent/params.py）完成通用檢查（FR-007）後，把去頭尾空白的字串原樣交給本模組；
本模組負責組合、寫法、國道、方向、名稱與里程範圍的檢查（data-model §3.1 步驟 2～6、§3.2 步驟 2～4），
並把結果轉成 ResolvedQuery／ByName／ByKm。錯誤一律拋 QueryError（transport 的通用檢查也用同一例外）。

Foundational（T015）只有型別與簽章；行為依序由 US1（最小版）、US2（名稱、推定、截斷）、US3（全部錯誤與順序）、
US5（resolve_places_query）填入。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

from app.domain.models import Direction, HighwayId

QueryErrorCode = Literal["INVALID_ARGUMENT", "HIGHWAY_REQUIRED", "PLACE_NOT_FOUND", "PLACE_AMBIGUOUS",
                         "KM_OUT_OF_RANGE"]


class QueryError(Exception):
    """agent 群組的參數錯誤（FR-015）：一律 400 {code, message, details}。

    message 為可直接轉述的中文；details 的鍵用契約的 camelCase 名稱（fields、allowed、name、candidates、places、
    km、range）。"""

    def __init__(self, code: QueryErrorCode, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code: QueryErrorCode = code
        self.message = message
        self.details: dict[str, Any] = details if details is not None else {}


@dataclass(frozen=True, slots=True)
class ConditionsArgs:
    """GET /conditions 的原始參數（已去頭尾空白）；未給為 None。from 為保留字，欄位名 from_。"""

    highway: str | None = None
    from_: str | None = None
    to: str | None = None
    at: str | None = None
    radius_km: str | None = None
    direction: str | None = None


@dataclass(frozen=True, slots=True)
class PlacesArgs:
    """GET /places 的原始參數（已去頭尾空白）；未給為 None。"""

    highway: str | None = None
    name: str | None = None
    km: str | None = None


@dataclass(frozen=True, slots=True)
class ResolvedQuery:
    """解析後的路況查詢（data-model §4）。

    directions 為 1 或 2 個，雙向時遞減方向（N 或 W）在前（FR-008）；lo、hi 已截到國道端點、lo ≤ hi、取到小數 3 位。"""

    highway: HighwayId
    directions: tuple[Direction, ...]
    lo: float
    hi: float


@dataclass(frozen=True, slots=True)
class ByName:
    """以名稱查地點（FR-019）；highway 為 None 時查全部國道。"""

    highway: HighwayId | None
    text: str


@dataclass(frozen=True, slots=True)
class ByKm:
    """以國道＋里程查前後交流道（FR-019）。"""

    highway: HighwayId
    km: float


PlacesQuery = ByName | ByKm


def resolve_conditions(args: ConditionsArgs, places: dict[str, dict[str, float]]) -> ResolvedQuery:
    """data-model §3.1 步驟 2～6：組合 → 範圍寫法 → 國道 → 方向 → 名稱 → 里程範圍；一次只拋一個 QueryError。

    places 為 {國道: {地點名稱: 里程}}（全部地點，含服務區、轉接道）。"""
    raise NotImplementedError


def resolve_places_query(args: PlacesArgs, places: dict[str, dict[str, float]]) -> PlacesQuery:
    """data-model §3.2 步驟 2～4：組合 → 寫法 → 國道 → 里程範圍（國道範圍在此以 highway_range 由 places 算出）。"""
    raise NotImplementedError
