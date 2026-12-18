"""判讀摘要（spec 偏離 D-5 i；research R-3）：新寫函式，舊工具無此功能。

去掉國道、層別、方向、里程、類別詞與行車提醒後的剩餘描述，數字與中文之間補空白
（「國1北向106-100K壅塞 車速30以下」→「車速 30 以下」）。剩餘為空時回空字串（前端不顯示）。
去除後內容為空（只剩空白、逗號或頓號）的成對括號一併移除（CR-02 R-04）：
「(國1)高架18至13壅塞」→「」、「車速30(國1)40以下」→「車速 30 40 以下」；巢狀者反覆移除。
層別詞中的改走句（「改走高架／平面／汐五高架／五楊高架」）整段保留（006 CR-03 R-03）。
「車道施工」不改寫成「車道封閉」（009 CR-03 R-08）：「施工」照類別詞移除，「內側車道施工」→「內側車道」。
只保證 Prototype fixture 與 EV[].sum 逐字相符（例外：E11 為「內側車道」，不再與 EV[].sum「內側車道封閉」
相符，009 CR-03）；真實訊息只保證不含上述詞。
"""

from __future__ import annotations

import re

from app.domain.interpret import DETOUR_LEVEL, LANE_WORD, LEVEL_WORD

# 類別詞（FR-004 類別名稱）；「封閉」保留為描述（「外側車道封閉」）
CATEGORY_WORDS: tuple[str, ...] = ("事故", "障礙", "壅塞", "施工", "管制", "天候")

_CJK = r"一-鿿"
_NUM = r"\d+(?:\.\d+)?"
# 第一個分支 keep 比對改走句（006 CR-03 R-03）並原樣保留：它從「改」起比對、整段吃下，
# 句中的層別詞就不會被後面的層別分支移除；其餘分支命中者替換為空白
_REMOVE = re.compile(
    "|".join([
        rf"(?P<keep>{DETOUR_LEVEL})",  # 改走句，保留
        r"國\s*\d+\s*[甲乙]?",  # 國道
        LEVEL_WORD,  # 層別
        r"[南北東西][向上下]|雙向",  # 方向
        rf"{_NUM}\s*(?:[-~至]\s*{_NUM}\s*)?[Kk](?![Mm])",  # 里程（單點／範圍）
        rf"{_NUM}\s*[-~至]\s*{_NUM}(?!\d)(?=\s*(?:(?:多處)?壅塞|{LANE_WORD}))",  # 範圍無 K、接壅塞或車道詞（006 CR-02）
        *CATEGORY_WORDS,
        r"注意|減速慢行|請減速|前方",  # 行車提醒與位置贅詞
    ])
)
# 去除後內容為空的成對括號（CR-02 R-04）：半形 ()、全形（）、[]、【】、「」
_EMPTY_INNER = r"[\s,，、]*"
_EMPTY_BRACKETS = re.compile(
    "|".join(rf"{re.escape(o)}{_EMPTY_INNER}{re.escape(c)}" for o, c in ("()", "（）", "[]", "【】", "「」"))
)
# TDX 類型標籤字首（006 CR-01 R-01）：限原文最前且後接空白者整體移除；只在迴圈前套用一次，
# 避免移除其他詞後拼出新字首而吃掉句中詞（「內線散落物」「26K 散落物 注意」保留）
_TYPE_LABEL = re.compile(r"^(?:交通壅塞|交通事故|施工維護|散落物)\s+")
_SPACE_NEAR_CJK = re.compile(rf"\s+(?=[{_CJK}])|(?<=[{_CJK}])\s+")
_SPACES = re.compile(r"\s+")
_DIGIT_CJK = re.compile(rf"(?<=\d)(?=[{_CJK}])|(?<=[{_CJK}])(?=\d)")


def summarize(text: str) -> str:
    s = _TYPE_LABEL.sub("", text, count=1)
    while True:  # 去除後可能拼出新的詞（如「事國1故」）或外層空括號，反覆到不再變動
        prev = s
        s = _REMOVE.sub(lambda m: m["keep"] or " ", s)
        s = _EMPTY_BRACKETS.sub(" ", s)  # 以空白替換，使相鄰數字不相連
        s = _SPACE_NEAR_CJK.sub("", s)
        s = _SPACES.sub(" ", s).strip()
        if s == prev:
            break
    return _DIGIT_CJK.sub(" ", s)
