"""T011：classify（FR-004；spec 偏離 D-5 b／f、D-6；research R-3 天候／宣導分界）。"""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.classify import classify
from app.domain.models import EVENT_CATEGORIES, MESSAGE_CATEGORIES


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # 事故（D-5 b：事故、火燒車、車禍）
        ("國1北向96K事故 佔用內側車道", "accident"),
        ("國1北向95.5K 火燒車", "accident"),
        ("國1北向95K 車禍 佔用外側車道", "accident"),
        ("汐五高架南向30.5K事故 佔用外側車道", "accident"),
        # 障礙（D-5 b：散落物、掉落物、故障車）
        ("國1南向35.2K 散落物 注意", "obstacle"),
        ("國1北向96K 掉落物 注意", "obstacle"),
        ("國3南向25.4K 故障車 佔用路肩", "obstacle"),
        ("北向95K 故障車 佔用路肩", "obstacle"),
        # 事故詞與障礙詞並存：以事故為準
        ("國1北向96K 事故 散落物", "accident"),
        # 事故、障礙之後才判壅塞
        ("國1北向96K事故 回堵", "accident"),
        # 壅塞
        ("國1北向106-100K壅塞 車速30以下", "congestion"),
        ("南向24-27K車多", "congestion"),
        ("台北出口 回堵", "congestion"),
        ("新竹出口車多 請提早變換車道", "congestion"),
        # 施工封閉管制
        ("國1北向108-107K 外側車道施工封閉", "work"),
        ("國1北向96K 搶修", "work"),
        ("國1北向96K 演練", "work"),
        ("雙向 20K 施工 封閉", "work"),
        ("今晚 23 時起 南向外側車道封閉預告", "work"),
        # 天候（D-5 c；research R-3：側風、強風、天雨、濃霧為天候）
        ("國1南向39-41K 強風 減速慢行", "weather"),
        ("注意側風 減速慢行", "weather"),
        ("天雨路滑 減速慢行", "weather"),
        ("濃霧 開啟霧燈", "weather"),
        ("豪雨 減速慢行", "weather"),
        ("國1北向50K 起霧 減速慢行", "weather"),
        ("大霧 開啟霧燈", "weather"),
        ("國5南向20K 陣風 減速", "weather"),
        # 宣導（D-6：行為提醒、無天候或路況詞）
        ("注意車距 減速慢行", "advisory"),
        ("請勿疲勞駕駛", "advisory"),
        ("注意壅塞 保持車距", "advisory"),
        ("行經施工路段 請減速", "advisory"),
        # 旅行時間（D-5 f：另認「往某地／甲-乙 n分鐘、n分」）
        ("往新竹 8分鐘", "travel_time"),
        ("安坑-中和 4分鐘", "travel_time"),
        ("往頭份 12分", "travel_time"),
        ("至新竹約 8 分", "travel_time"),  # 舊句型
    ],
)
def test_classify(text, expected):
    assert classify(text, None) == expected


def test_classify_type_1_is_travel_time():
    assert classify("新竹 8分", "1") == "travel_time"
    assert classify("國1北向96K事故", "1") == "travel_time"  # Type=1 優先（同舊檔）


@pytest.mark.parametrize(
    "text",
    [
        "國1北向96K事故 1死2傷",  # 死、傷
        "國1北向96K 火燒車 輕傷",
        "散落物 12月10日已清除",  # 月
        "故障車 2026年",  # 年
        "掉落物 1死",
    ],
)
def test_exclusion_words_apply_to_accident_and_obstacle(text):
    """D-5 b：排除字（死、傷、年、月）對事故與障礙皆適用。"""
    assert classify(text, None) not in ("accident", "obstacle")


def test_exclusion_falls_through_to_next_category():
    assert classify("12月10日起 夜間施工", None) == "work"  # 有「月」但施工照判


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # 天候以詞組判定，不用裸字「霧」「風」「雨」（D-5；避免地名與一般詞誤判）
        ("霧峰 注意車距 減速慢行", "advisory"),
        ("霧峰出口 請減速", "advisory"),
        ("注意通風", "advisory"),
        ("行車風險 請勿疲勞駕駛", "advisory"),
        ("風景區車多", "congestion"),
        ("前往風景區 請減速", "advisory"),
        ("雨刷 請檢查", "advisory"),
        ("注意側風 減速慢行", "weather"),
        ("天雨路滑", "weather"),
        ("天雨路滑 減速慢行", "weather"),
    ],
)
def test_weather_uses_phrases_not_bare_characters(text, expected):
    assert classify(text, None) == expected


def test_weather_takes_precedence_over_advisory():
    assert classify("注意側風 注意車距 減速慢行", None) == "weather"


@given(st.text(max_size=40), st.sampled_from([None, "0", "1", "2"]))
def test_classify_total(text, type_):
    assert classify(text, type_) in MESSAGE_CATEGORIES


def test_event_categories_order():
    """FR-010 顯示順序；travel_time／advisory 不在五類。"""
    assert EVENT_CATEGORIES == ("accident", "obstacle", "congestion", "work", "weather")
    assert set(MESSAGE_CATEGORIES) == set(EVENT_CATEGORIES) | {"travel_time", "advisory"}
