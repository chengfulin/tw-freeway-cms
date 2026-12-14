"""判讀摘要（spec 偏離 D-5 i；research R-3）：新寫函式，舊工具無此功能。

去掉國道、層別、方向、里程、類別詞與行車提醒後的剩餘描述，數字與中文之間補空白
（「國1北向106-100K壅塞 車速30以下」→「車速 30 以下」）。剩餘為空時回空字串（前端不顯示）。
去除後內容為空（只剩空白、逗號或頓號）的成對括號一併移除（CR-02 R-04）：
「(國1)高架18至13壅塞」→「」、「車速30(國1)40以下」→「車速 30 40 以下」；巢狀者反覆移除。
別名表字串原樣保留（CR-04 R-07）：「濱江街往建國高架封閉施工」→「濱江街往建國高架封閉」（不截成「建國」）。
只保證 Prototype fixture 與 EV[].sum 逐字相符；真實訊息只保證不含上述詞。
"""

from __future__ import annotations

import re

from app.domain.place_aliases import PLACE_ALIASES

# 類別詞（FR-004 類別名稱）；「封閉」保留為描述（「外側車道封閉」）
CATEGORY_WORDS: tuple[str, ...] = ("事故", "障礙", "壅塞", "施工", "管制", "天候")

_CJK = r"一-鿿"
_NUM = r"\d+(?:\.\d+)?"
# 別名表字串（所有國道，CR-04 R-07）：長者優先，置於 alternation 最前，命中時原樣保留
_ALIASES: tuple[str, ...] = tuple(
    sorted({a for aliases in PLACE_ALIASES.values() for a in aliases}, key=len, reverse=True)
)
_ALIAS_SET = frozenset(_ALIASES)
_REMOVE = re.compile(
    "|".join([
        *(re.escape(a) for a in _ALIASES),  # 別名（原樣保留）
        r"國\s*\d+\s*[甲乙]?",  # 國道
        r"(?:汐五|五楊)?高架|平面",  # 層別
        r"[南北東西][向上下]|雙向",  # 方向
        rf"{_NUM}\s*(?:[-~至]\s*{_NUM}\s*)?[Kk](?![Mm])",  # 里程（單點／範圍）
        rf"{_NUM}\s*[-~至]\s*{_NUM}(?=\s*(?:多處)?壅塞)",  # 範圍無 K、接壅塞
        *CATEGORY_WORDS,
        r"注意|減速慢行|請減速|前方",  # 行車提醒與位置贅詞
    ])
)
# 去除後內容為空的成對括號（CR-02 R-04）：半形 ()、全形（）、[]、【】、「」
_EMPTY_INNER = r"[\s,，、]*"
_EMPTY_BRACKETS = re.compile(
    "|".join(rf"{re.escape(o)}{_EMPTY_INNER}{re.escape(c)}" for o, c in ("()", "（）", "[]", "【】", "「」"))
)
# 只寫「車道施工」者，摘要為「車道封閉」（Prototype E11）
_LANE_WORK = re.compile(r"車道施工(?!封閉)")
_SPACE_NEAR_CJK = re.compile(rf"\s+(?=[{_CJK}])|(?<=[{_CJK}])\s+")
_SPACES = re.compile(r"\s+")
_DIGIT_CJK = re.compile(rf"(?<=\d)(?=[{_CJK}])|(?<=[{_CJK}])(?=\d)")


def _replace(m: re.Match[str]) -> str:
    """別名命中回傳原字（CR-04 R-07），其餘去除詞換成空白。"""
    return m.group(0) if m.group(0) in _ALIAS_SET else " "


def summarize(text: str) -> str:
    s = _LANE_WORK.sub("車道封閉", text)
    while True:  # 去除後可能拼出新的詞（如「事國1故」）或外層空括號，反覆到不再變動
        prev = s
        s = _REMOVE.sub(_replace, s)
        s = _EMPTY_BRACKETS.sub(" ", s)  # 以空白替換，使相鄰數字不相連
        s = _SPACE_NEAR_CJK.sub("", s)
        s = _SPACES.sub(" ", s).strip()
        if s == prev:
            break
    return _DIGIT_CJK.sub(" ", s)
