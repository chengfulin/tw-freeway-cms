"""看板訊息分類（FR-004；移植舊 classify，差異登記於 spec 偏離 D-5 b／f、D-6、research R-3）。

- D-5 b：舊 incident 拆為 accident（事故、火燒車、車禍）與 obstacle（散落物、掉落物、故障車）；排除字兩者皆適用。
- D-5 f：旅行時間另認「往某地 n分鐘」「甲-乙 n分」句型。
- R-3：含天候現象詞組（濃霧、豪雨、側風、路滑…）者為天候；只有行為提醒者為宣導（D-6 宣導不出）。
  不用裸字「霧」「風」「雨」（D-5：避免「霧峰」「風險」「通風」「風景區」誤判）。
"""

from __future__ import annotations

import re

from app.domain.models import MessageCategory

_RE_TRAVEL_OLD = re.compile(r"至.+約\s*\d+\s*分")
_RE_TRAVEL_NEW = re.compile(
    r"(?:往[一-鿿]+|[一-鿿]+\s*[-~]\s*[一-鿿]+)\s*\d+\s*分(?:鐘)?\s*$")
_RE_ACCIDENT = re.compile(r"事故|火燒車|車禍")
_RE_OBSTACLE = re.compile(r"散落物|掉落物|故障車")
_RE_EXCLUDE = re.compile(r"死|傷|年|月")
_RE_CONGESTION = re.compile(r"壅塞|回堵|車多")
_RE_WORK = re.compile(r"施工|搶修|整修|封|管制|演練")
# 前段為舊檔天候詞；後段為新增詞組（research R-3、D-5）
_RE_WEATHER = re.compile(
    r"天候|天侯|天雨|雨中|雨天|濕滑|溼滑|濃霧|強風|側風"
    r"|大雨|豪雨|暴雨|下雨|降雨|陣雨|雷雨|起霧|大霧|霧區|陣風|颱風|路滑")


def classify(text: str, type_: str | None) -> MessageCategory:
    if type_ == "1" or _RE_TRAVEL_OLD.search(text) or _RE_TRAVEL_NEW.search(text):
        return "travel_time"
    if not _RE_EXCLUDE.search(text):
        if _RE_ACCIDENT.search(text):
            return "accident"
        if _RE_OBSTACLE.search(text):
            return "obstacle"
    if _RE_CONGESTION.search(text) and "注意壅塞" not in text:
        return "congestion"
    if _RE_WORK.search(text) and "行經施工路段" not in text:
        return "work"
    if _RE_WEATHER.search(text):
        return "weather"
    return "advisory"
