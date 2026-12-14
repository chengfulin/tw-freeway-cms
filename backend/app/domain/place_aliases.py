"""人工維護的地名別名表（004 CR-03，R-06）：看板常以周邊道路描述交流道附近的施工封閉。

別名以（國道、別名）為鍵，對應該國道交流道名稱與層別（層別可為 None，交由基準規則判讀）。
別名指實體匝道，層別是地理事實，命中時優先於原文「高架」「平面」字樣與看板層別（DEC-10）。
"""

from __future__ import annotations

from app.domain.models import Level

# 國道 → {別名: (交流道名稱, 層別)}
PLACE_ALIASES: dict[str, dict[str, tuple[str, Level]]] = {
    "1": {
        "濱江街": ("圓山", "surface"),
        "建國高架": ("圓山", "surface"),
    },
}


def alias_words(highway: str) -> tuple[str, ...]:
    """該國道的所有別名字串。"""
    return tuple(PLACE_ALIASES.get(highway, {}))


def find_alias(text: str, highway: str, table: dict[str, float]) -> tuple[str, Level] | None:
    """原文中最先出現、且對應交流道存在於該國道交流道表的別名 → (交流道名稱, 層別)；未命中回 None。

    對應交流道不在交流道表時視為未命中（CR-03-7），不拋例外。
    """
    hits = [(text.find(alias), place, level) for alias, (place, level) in PLACE_ALIASES.get(highway, {}).items()
            if alias in text and place in table]
    if not hits:
        return None
    _, place, level = min(hits, key=lambda h: h[0])
    return place, level
