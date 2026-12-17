"""008 agent 群組的查詢參數解析（data-model §1、§2、§3、§4；FR-002～FR-008、FR-019）。

transport（transport/agent/params.py）完成通用檢查（FR-007）後，把去頭尾空白的字串原樣交給本模組；
本模組負責組合、寫法、國道、方向、名稱與里程範圍的檢查（data-model §3.1 步驟 2～6、§3.2 步驟 2～4），
並把結果轉成 ResolvedQuery／ByName／ByKm。錯誤一律拋 QueryError（transport 的通用檢查也用同一例外）。
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any, Literal

from app.domain.models import DEC_DIR, HIGHWAYS, INC_DIR, Direction, HighwayId
from app.domain.places import highway_range, normalize_name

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


# 里程寫法（FR-003）：數字只認半形（re.ASCII，\s 也只認半形空白）
_RE_KM = re.compile(r"(\d+(?:\.\d+)?)(?:\s*[Kk])?", re.ASCII)
_RE_KM_PLUS_M = re.compile(r"(\d+)[Kk]\+(\d{1,3})", re.ASCII)
_RE_KM_LIKE = re.compile(r"[0-9+-]", re.ASCII)  # 以數字或正負號開頭：當成里程看待，不當名稱
_RE_RADIUS = re.compile(r"(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", re.ASCII)
_RE_PLACE_SUFFIX = re.compile(r"(系統)?(交流道|端)$")

DEFAULT_RADIUS_KM = 3.0


KM_NOTATION_HINT = "請寫成 33 或 33.5K（33K+500 即 33.5K；直接寫在網址裡的 + 須編碼為 %2B，否則會變成空白）"


def _fmt_km(km: float) -> str:
    """最多 3 位小數、去掉尾端的 0；不用科學記號（訊息要能直接轉述）。"""
    return f"{km:.3f}".rstrip("0").rstrip(".")


def _quote(names: list[str]) -> str:
    return "與".join(f"「{n}」" for n in names)


def _invalid(fields: list[str], message: str, **extra: Any) -> QueryError:
    return QueryError("INVALID_ARGUMENT", message, {"fields": fields, **extra})


def _found_on(places: dict[str, dict[str, float]], text: str, exclude: str | None = None) -> dict[str, list[str]]:
    """名稱在各國道的候選（FR-004 的比對）；沒有候選的國道不列。"""
    return {h: hits for h in HIGHWAYS if h != exclude for hits in [match_place(places.get(h, {}), text)[1]] if hits}


def parse_km(value: str) -> float | None:
    """FR-003 里程寫法：`33`、`33.5`、`33.5K`（K 大小寫皆可、前面可有空白）、`33K+500`（公里加公尺 → 33.5；
    公尺為 0–999）。

    不是里程時回 None（是否為格式錯誤由呼叫端依開頭字元判斷）。"""
    if m := _RE_KM.fullmatch(value):
        return float(m.group(1))
    if m := _RE_KM_PLUS_M.fullmatch(value):
        return int(m.group(1)) + int(m.group(2)) / 1000
    return None


def match_place(table: dict[str, float], text: str) -> tuple[str | None, list[str]]:
    """FR-004 名稱比對 → (唯一符合的名稱, 候選名稱)；與 skill 的 find_place 相同。

    「臺」視同「台」；依序為完全相同 → 去掉結尾「交流道」「端」（保留「系統」）後相同 → 名稱包含該文字。
    前兩段命中時候選只有它；包含者恰一個才算唯一符合，零個或多個時第一個值為 None。"""
    text = normalize_name(text)
    if text in table:
        return text, [text]
    core = _RE_PLACE_SUFFIX.sub(r"\1", text)
    if core in table:
        return core, [core]
    hits = [n for n in table if core and core in n]
    return (hits[0] if len(hits) == 1 else None), hits


def both_directions(highway: str) -> tuple[Direction, Direction]:
    """雙向；遞減方向（N 或 W）在前（FR-008）。"""
    return DEC_DIR[highway], INC_DIR[highway]


def _parse_radius(value: str | None) -> float | None:
    """radiusKm：有限正數（FR-002）；省略為預設 3；不合法時回 None。"""
    if value is None:
        return DEFAULT_RADIUS_KM
    if not _RE_RADIUS.fullmatch(value):
        return None
    r = float(value)
    return r if math.isfinite(r) and r > 0 else None


def _infer_highway(places: dict[str, dict[str, float]], names: list[str]) -> HighwayId:
    """FR-005：省略 highway 時，恰有一條國道讓每個名稱都至少有一個候選（含歧義者）即採用。

    其餘情況依 data-model §3.1 步驟 3b～3d 拋出：只給里程、沒有國道具備全部名稱、多條國道都具備。"""
    if not names:
        raise QueryError("HIGHWAY_REQUIRED", "只給里程時必須指定國道 highway（1、2、3、5）。", {"candidates": {}})
    unique = list(dict.fromkeys(names))
    found = {n: _found_on(places, n) for n in unique}
    roads = [h for h in HIGHWAYS if all(h in found[n] for n in unique)]
    if len(roads) == 1:
        return roads[0]
    if not roads:
        where = "；".join(f"「{n}」在國道 {'、'.join(found[n])} 號" if found[n] else f"查無「{n}」"
                         for n in unique)
        head = f"沒有一條國道同時有{_quote(unique)}" if len(unique) > 1 else f"沒有一條國道有「{unique[0]}」"
        raise QueryError("PLACE_NOT_FOUND", f"{head}（{where}）。",
                         {"places": [{"name": n, "foundOn": found[n]} for n in unique]})
    candidates = {h: sorted({c for n in unique for c in found[n][h]}) for h in roads}
    raise QueryError("HIGHWAY_REQUIRED",
                     f"{_quote(unique)}在國道 {'、'.join(roads)} 號都有，請以 highway 指定國道。",
                     {"candidates": candidates})


def _name_error(places: dict[str, dict[str, float]], highway: str, text: str, candidates: list[str]) -> QueryError:
    """data-model §3.1 步驟 5：該國道有多個包含者 → PLACE_AMBIGUOUS；沒有 → PLACE_NOT_FOUND。

    PLACE_NOT_FOUND 的 foundOn 為其他國道的候選，都沒有時為空物件。"""
    if candidates:
        return QueryError("PLACE_AMBIGUOUS",
                          f"「{text}」在國道 {highway} 號有多個符合，請指定其一：{'、'.join(candidates)}。",
                          {"name": text, "candidates": candidates})
    others = _found_on(places, text, exclude=highway)
    where = "；".join(f"國道 {h} 號有「{'、'.join(c)}」" for h, c in others.items())
    hint = f"{where}，可改查該國道" if others else "請確認名稱，或改用里程"
    return QueryError("PLACE_NOT_FOUND", f"國道 {highway} 號沒有「{text}」；{hint}。",
                      {"places": [{"name": text, "foundOn": others}]})


def _out_of_range(highway: str, km: float, min_km: float, max_km: float) -> QueryError:
    """data-model §3.1 步驟 6：km 為 from 的里程（起迄皆超出時）或中心點。"""
    span = f"{_fmt_km(min_km)}–{_fmt_km(max_km)}K"
    return QueryError("KM_OUT_OF_RANGE", f"國道 {highway} 號的里程範圍是 {span}，{_fmt_km(km)}K 不在範圍內。",
                      {"km": km, "range": [min_km, max_km]})


def resolve_conditions(args: ConditionsArgs, places: dict[str, dict[str, float]]) -> ResolvedQuery:
    """data-model §3.1 步驟 2～6：組合 → 範圍寫法 → 國道 → 方向 → 名稱 → 里程範圍；一次只拋一個錯誤。

    places 為 {國道: {地點名稱: 里程}}（全部地點，含服務區、轉接道）。範圍為 from＋to，或 at＋radiusKm（預設 3）；
    from、to、at 可為里程或名稱。方向：指定時照指定（both＝雙向）；未指定且起迄皆為名稱、里程不同時依起迄順序
    推定；其餘雙向（遞減方向在前）。範圍截到國道端點（DEC-5），取由小到大、小數 3 位。

    錯誤的 code、details 與 message 依 data-model §3.1 的表；message 寫出修正方式，讓 agent 可直接轉述。"""
    # 2a～2d 參數組合
    if args.at is not None and (args.from_ is not None or args.to is not None):
        mixed = [n for n, v in (("from", args.from_), ("to", args.to)) if v is not None]
        raise _invalid(["at", *mixed], f"範圍請擇一：from＋to，或 at；請移除 {'、'.join(mixed)}。")
    if args.from_ is None and args.to is None and args.at is None:
        raise _invalid(["from", "to", "at"], "請以 from＋to 或 at 指定範圍。")
    if args.radius_km is not None and args.at is None:
        raise _invalid(["radiusKm"], "radiusKm 只能與 at 併用；以 from＋to 查詢時請移除 radiusKm。")
    if args.at is None and (args.from_ is None or args.to is None):
        if args.to is None:
            raise _invalid(["to"], "只給了起點，請加上迄點 to；查單點請改用 at。")
        raise _invalid(["from"], "只給了迄點，請加上起點 from；查單點請改用 at。")
    # 2e 範圍寫法：每個值為里程或名稱；以數字或正負號開頭卻不合里程格式者為格式錯誤
    named = [(n, v) for n, v in (("from", args.from_), ("to", args.to), ("at", args.at)) if v is not None]
    ends = [v for _, v in named]
    kms = [parse_km(v) for v in ends]
    for (field, v), km in zip(named, kms, strict=True):
        if km is None and _RE_KM_LIKE.match(v):
            raise _invalid([field], f"{field} 的里程寫法不正確，{KM_NOTATION_HINT}；名稱不可以數字或正負號開頭。")
    # 2f radiusKm
    radius = _parse_radius(args.radius_km)
    if radius is None:
        raise _invalid(["radiusKm"], "radiusKm 須為大於 0 的數字（公里），例如 3。")
    names = [v for v, km in zip(ends, kms, strict=True) if km is None]
    # 3 國道
    if args.highway is None:
        highway = _infer_highway(places, names)
    elif args.highway in HIGHWAYS:
        highway = args.highway  # type: ignore[assignment]
    else:
        raise _invalid(["highway"], "國道 highway 只能是 1、2、3、5。", allowed=list(HIGHWAYS))
    # 4 方向（值是否合法；推定需名稱里程，於名稱換算後決定）
    both = both_directions(highway)
    if args.direction is not None and args.direction != "both" and args.direction not in both:
        raise _invalid(["direction"], f"國道 {highway} 號的方向 direction 只有 {'、'.join(both)}，雙向請用 both。",
                       allowed=list(both))
    # 5 名稱 → 里程
    table = places.get(highway, {})
    points: list[float] = []
    for v, km in zip(ends, kms, strict=True):
        if km is None:
            hit, candidates = match_place(table, v)
            if hit is None:
                raise _name_error(places, highway, v, candidates)
            km = table[hit]
        points.append(km)
    # 6 里程範圍：與國道範圍沒有交集（at 為中心點在外）才是錯誤，部分超出截到端點
    min_km, max_km = highway_range(places, highway)
    if args.at is not None:
        center = points[0]
        if not min_km <= center <= max_km:
            raise _out_of_range(highway, center, min_km, max_km)
        lo, hi = center - radius, center + radius
    else:
        lo, hi = sorted(points)
        if hi < min_km or lo > max_km:
            raise _out_of_range(highway, points[0], min_km, max_km)
    lo, hi = max(lo, min_km), min(hi, max_km)
    if args.direction == "both":
        directions: tuple[Direction, ...] = both
    elif args.direction is not None:
        directions = (args.direction,)  # type: ignore[assignment]
    elif args.at is None and len(names) == 2 and points[0] != points[1]:
        directions = (INC_DIR[highway] if points[1] > points[0] else DEC_DIR[highway],)
    else:
        directions = both
    return ResolvedQuery(highway=highway, directions=directions, lo=round(lo, 3), hi=round(hi, 3))


def resolve_places_query(args: PlacesArgs, places: dict[str, dict[str, float]]) -> PlacesQuery:
    """data-model §3.2 步驟 2～4：組合 → 寫法 → 國道 → 里程範圍；一次只拋一個錯誤。

    name 與 km 恰給一個。name 原樣交給 find_places（正規化在那裡），可加 highway 限定國道；km 的寫法同 FR-003
    （parse_km），任何不合格式者（含以文字開頭）皆為格式錯誤，且必須指定 highway、落在國道範圍內（highway_range，
    端點含入）。"""
    # 2a 組合
    if (args.name is None) == (args.km is None):
        raise _invalid(["name", "km"], "請以 name 或 highway＋km 擇一查詢。")
    # 2b 寫法
    km = None
    if args.km is not None:
        km = parse_km(args.km)
        if km is None:
            raise _invalid(["km"], f"km 的里程寫法不正確，{KM_NOTATION_HINT}。")
    # 3 國道
    if args.highway is not None and args.highway not in HIGHWAYS:
        raise _invalid(["highway"], "國道 highway 只能是 1、2、3、5。", allowed=list(HIGHWAYS))
    highway: HighwayId | None = args.highway  # type: ignore[assignment]
    if km is None:
        assert args.name is not None
        return ByName(highway=highway, text=args.name)
    if highway is None:
        raise QueryError("HIGHWAY_REQUIRED", "以里程查詢時必須指定國道 highway（1、2、3、5）。", {"candidates": {}})
    # 4 里程範圍
    min_km, max_km = highway_range(places, highway)
    if not min_km <= km <= max_km:
        raise _out_of_range(highway, km, min_km, max_km)
    return ByKm(highway=highway, km=km)
