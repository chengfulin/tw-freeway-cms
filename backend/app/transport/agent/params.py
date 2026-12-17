"""agent 群組的通用參數檢查（FR-007；data-model §3.1 步驟 1、§3.2 步驟 1）。

直接讀 request.query_params.multi_items()（FastAPI 的 Query 宣告只用來讓開發模式 OpenAPI 列出參數），依序檢查：
1a 不認得的名稱（大小寫依契約；details.fields 依出現順序）→ 1b 同一參數出現多次 → 1c 空值（去頭尾空白後）或超過
20 字。一次只回一種錯誤，以 QueryError("INVALID_ARGUMENT", …) 拋出；通過時回傳去頭尾空白的 ConditionsArgs／
PlacesArgs，其餘檢查交給 domain/query.py。
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence

from starlette.requests import Request

from app.domain.query import ConditionsArgs, PlacesArgs, QueryError

MAX_VALUE_LEN = 20

# 契約參數名稱 → ConditionsArgs／PlacesArgs 欄位名稱（依契約順序）
CONDITIONS_PARAMS: dict[str, str] = {"highway": "highway", "from": "from_", "to": "to", "at": "at",
                                     "radiusKm": "radius_km", "direction": "direction"}
PLACES_PARAMS: dict[str, str] = {"highway": "highway", "name": "name", "km": "km"}


def _ordered_unique(names: Sequence[str]) -> list[str]:
    return list(dict.fromkeys(names))


def check_generic(items: Sequence[tuple[str, str]], allowed: dict[str, str]) -> dict[str, str]:
    """通用檢查；通過時回傳 {欄位名稱: 去頭尾空白的值}。"""
    unknown = _ordered_unique([k for k, _ in items if k not in allowed])
    if unknown:
        raise QueryError("INVALID_ARGUMENT", f"不認得的參數：{'、'.join(unknown)}。", {"fields": unknown})
    counts = Counter(k for k, _ in items)
    dup = _ordered_unique([k for k, _ in items if counts[k] > 1])
    if dup:
        raise QueryError("INVALID_ARGUMENT", f"參數重複：{'、'.join(dup)}。", {"fields": dup})
    values = {k: v.strip() for k, v in items}
    bad = [k for k, v in values.items() if not v or len(v) > MAX_VALUE_LEN]
    if bad:
        raise QueryError("INVALID_ARGUMENT", f"{'、'.join(bad)} 不可為空，且不可超過 {MAX_VALUE_LEN} 字。",
                         {"fields": bad})
    return {allowed[k]: v for k, v in values.items()}


def conditions_args(request: Request) -> ConditionsArgs:
    return ConditionsArgs(**check_generic(request.query_params.multi_items(), CONDITIONS_PARAMS))


def places_args(request: Request) -> PlacesArgs:
    return PlacesArgs(**check_generic(request.query_params.multi_items(), PLACES_PARAMS))
