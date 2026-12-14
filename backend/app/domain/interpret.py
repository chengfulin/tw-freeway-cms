"""看板文字判讀國道、方向、層別與里程（FR-006；移植舊 match_places／interpret）。

判讀結果與舊檔逐欄相同（SC-005），另加兩個旗標供 build_events 套用 spec 偏離：
- place_only（D-5 d）：只命中單一出入口（無里程、非「甲至乙」）；place_kind 記其種類（出口／入口／出入口，
  004 CR-01），供 build_events 判斷「某出口壅塞」是否成事件（004 R-01）。
- other_highway（D-5 e）：文字開頭寫的國道（含支線，如「國3甲」）不是看板所在國道。
- place_alias（004 CR-03）：里程、「甲至乙」、出入口皆未命中，以人工別名表（place_aliases）定位到交流道；
  層別取別名表值（表值為 None 時以去除別名字串的原文重判）。是否成事件另由 build_events 依 R-05 判斷。
"""

from __future__ import annotations

import re

from app.domain.models import DEC_DIR, INC_DIR, ZH_DIR, Board, Direction, Level, PlaceKind, Where
from app.domain.place_aliases import alias_words, find_alias

RE_ROAD = re.compile(r"(國|台|快)\s*(\d+)\s*(甲|乙)?")
RE_RANGE = re.compile(
    r"(?<![\d.])(\d+(?:\.\d+)?)\s*(?:-|~|至)\s*(\d+(?:\.\d+)?)\s*(?:[Kk](?![Mm])|(?=\s*(?:多處)?壅塞))"
)
RE_POINT = re.compile(r"(?<![\d.\-~至])(\d+(?:\.\d+)?)\s*[Kk](?![Mm])")
_RE_DIR = re.compile(r"([南北東西])[向上下]")
_RE_SUFFIX = re.compile(r"(交流道|系統|端)$")
# 地名前的方向字須緊接在非中文字或「封閉往向」之後，避免把別的詞的一部分當成方向
_BEFORE = r"(?:(?<![一-鿿])|(?<=[封閉往向]))([南北東西])?"
_GATE = r"(?P<gate>出入口|出口|入口|出|入)"
_GATE_KIND: dict[str, PlaceKind] = {"出入口": "both", "出口": "exit", "入口": "entrance"}  # 單字「出」「入」不分種類


def match_places(
    text: str, table: dict[str, float],
) -> tuple[str, float, float, Direction | None, bool, PlaceKind | None] | None:
    """文字中的「甲至乙」或「某某出口／入口」對應到交流道里程。

    回傳 (地名, km_from, km_to, 緊貼地名的方向字, 是否只命中單一出入口, 出入口種類)。出入口種類只在命中
    單一出入口時有值（「出入口」both、「出口」exit、「入口」entrance；單字「出」「入」為 None）；索引 0–4
    與基準相同（004 CR-01 只在尾端附加）。同名的交流道與系統交流道，文字沒寫「系統」時取前者。
    """
    cores: dict[str, str] = {}
    for name in sorted(table, key=lambda n: (n.endswith("系統"), n)):
        core = _RE_SUFFIX.sub("", name)
        if len(core) >= 2 and (core not in cores or name in text):
            cores[core] = name
    alt = "|".join(re.escape(c) for c in sorted(cores, key=len, reverse=True))
    if not alt:
        return None
    m = re.search(rf"{_BEFORE}({alt})(?:交流道|系統)?至({alt})", text)
    if m:
        a, b = cores[m.group(2)], cores[m.group(3)]
        return f"{a}至{b}", table[a], table[b], ZH_DIR.get(m.group(1) or ""), False, None
    m = re.search(rf"{_BEFORE}({alt})(?:交流道|系統)?([南北東西])?向?{_GATE}", text)
    if not m:  # 方向字前是其他中文字時，不取前綴方向再比一次
        m = re.search(rf"()({alt})(?:交流道|系統)?([南北東西])?向?{_GATE}", text)
    if m:
        name = cores[m.group(2)]
        return (name, table[name], table[name], ZH_DIR.get(m.group(3) or m.group(1) or ""), True,
                _GATE_KIND.get(m.group("gate")))
    return None


def interpret(text: str, board: Board, places: dict[str, dict[str, float]]) -> Where:
    """從看板文字判讀事件所在國道、方向與里程範圍；判讀不出的欄位為 None。"""
    m = RE_ROAD.search(text)
    road: str | None
    if m:
        road_label = m.group(1) + m.group(2) + (m.group(3) or "")
        road = m.group(2) if m.group(1) == "國" and not m.group(3) and m.group(2) in INC_DIR else None
        other_highway = m.group(1) == "國" and road_label != "國" + board.highway
    else:
        road_label, road = "國" + board.highway, board.highway
        other_highway = False
    same_road = road == board.highway
    level = _level(text, road, same_road and not m, board)

    both_dirs = "雙向" in text
    dm = None if both_dirs else _RE_DIR.search(text)
    direction: Direction | None = ZH_DIR[dm.group(1)] if dm else None
    if road and direction and direction not in (INC_DIR[road], DEC_DIR[road]):
        road_label = "其他道路"
        road = None  # 方向與這條國道不符（例如國 1 看板上的「西向」），講的是沒寫出名稱的別條路
    km_from: float | None = None
    km_to: float | None = None
    place: str | None = None
    place_only = False
    place_kind: PlaceKind | None = None
    place_alias = False
    rest = text[m.end():] if m else text
    r = RE_RANGE.search(rest)
    if r:
        km_from, km_to = float(r.group(1)), float(r.group(2))
        if direction is None and road and km_from != km_to and not both_dirs:
            direction = INC_DIR[road] if km_to > km_from else DEC_DIR[road]
    else:
        p = RE_POINT.search(rest)
        if p:
            km_from = km_to = float(p.group(1))
        elif road:
            hit = match_places(text, places.get(road, {}))
            if hit:
                place, km_from, km_to, hint, place_only, place_kind = hit
                if direction is None and hint in (INC_DIR[road], DEC_DIR[road]):
                    direction = hint
            elif same_road:  # 004 CR-03：別名只在國道＝別名所屬國道＝看板所在國道時生效
                alias = find_alias(text, road, places.get(road, {}))
                if alias:
                    place, alias_level = alias
                    km_from = km_to = places[road][place]  # 須在方向回填（看板方向）之前設
                    place_alias = True
                    if alias_level is not None:
                        level = alias_level
                    else:
                        stripped = text
                        for word in alias_words(road):
                            stripped = stripped.replace(word, "")
                        level = _level(stripped, road, same_road and not m, board)
    if direction is None and road and km_from is not None and km_to is not None and km_from != km_to \
            and not both_dirs:
        direction = INC_DIR[road] if km_to > km_from else DEC_DIR[road]
    if direction is None and road and same_road and km_from is not None and not both_dirs:
        direction = board.direction
    return Where(
        highway=road,  # type: ignore[arg-type]  # road 只會是 INC_DIR 的鍵
        road_label=road_label,
        level=level,
        direction=direction,
        km_from=km_from,
        km_to=km_to,
        place=place,
        place_only=place_only,
        place_kind=place_kind,
        other_highway=other_highway,
        place_alias=place_alias,
    )


def _level(text: str, road: str | None, board_level_applies: bool, board: Board) -> Level:
    """層別：國 1 原文寫「高架」「平面」者依原文；否則未寫國道前綴的同國道訊息沿用高架看板。"""
    level: Level = None
    if road == "1":
        level = "elevated" if "高架" in text else "surface" if "平面" in text else None
    if level is None and board_level_applies and board.elevated:
        level = "elevated"
    return level
