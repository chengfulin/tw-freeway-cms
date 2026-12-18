"""T013：summarize 判讀摘要（spec 偏離 D-5 i；research R-3）。

Prototype 的 EV[].sum 為人工撰寫；只保證 fixture 逐字相符，真實訊息只要求不含國道、方向、里程、類別詞。
已登記的例外見 SUM_OVERRIDE（fixture 由 tools/extract_prototype_fixtures.mjs 自 Prototype 產生，不手改）。
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.mileage import norm_text
from app.domain.summarize import CATEGORY_WORDS, summarize

EVENTS = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures" / "prototype-v3" / "events.json").read_text(encoding="utf-8")
)["data"]


# 已登記的例外：判讀摘要與 Prototype EV[].sum 不逐字相符者
# - 009 CR-03（R-08）：E11「國3南向20-22K 內側車道施工」不再把「車道施工」改寫成「車道封閉」
SUM_OVERRIDE = {"E11": "內側車道"}


def _lead_text(ev: dict) -> str:
    """事件摘要取範圍最長的那則（同 build_events）；fixture 中每筆的第一則即為範圍最長者。"""
    return norm_text(ev["src"][0][1])


@pytest.mark.parametrize("ev", EVENTS, ids=[e["id"] for e in EVENTS])
def test_fixture_summary_matches_prototype(ev):
    assert summarize(_lead_text(ev)) == SUM_OVERRIDE.get(ev["id"], ev["sum"])


def test_fixture_has_all_prototype_events():
    ids = [e["id"] for e in EVENTS]
    assert [i for i in ids if i.startswith("E")] == [f"E{n}" for n in range(1, 18)]  # E1–E17
    assert "N1" in ids


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("車速30以下", "車速 30 以下"),
        ("國1北向96K事故", ""),  # 去掉國道、方向、里程、類別詞後無剩餘 → 空字串（不顯示）
        ("國1南向39-41K 強風 減速慢行", "強風"),
        ("", ""),
    ],
)
def test_summarize_examples(text, expected):
    assert summarize(text) == expected


# CR-02（R-04）：去除後只剩空白或逗號、頓號的成對括號一併移除，以空白替換後收合
@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("(國1)高架18至13壅塞", ""),  # CR-02-1
        ("14-17日23-6時封(國3)南向中和至土城", "14-17 日 23-6 時封中和至土城"),  # CR-02-2
        ("（國1）北向 車多", "車多"),  # CR-02-3 全形括號（正式流程已由 norm_text 轉半形）
        ("(外側車道)封閉", "(外側車道)封閉"),  # CR-02-4 括號內仍有文字 → 保留
        ("( , )車多", "車多"),  # CR-02-6 只剩空白或逗號視為空
        ("((國1))車多", "車多"),  # CR-02-6 巢狀反覆移除
        ("[國1]車多", "車多"),  # CR-02-6
        ("【國1】車多", "車多"),  # CR-02-6
        ("「國1」車多", "車多"),  # CR-02-6
        ("（，、）車多", "車多"),  # 全形逗號、頓號
        ("車速30(國1)40以下", "車速 30 40 以下"),  # CR-02-7 相鄰數字不相連
    ],
)
def test_summarize_removes_empty_brackets(text, expected):
    assert summarize(text) == expected


# ---------- 性質 ----------

RE_HIGHWAY = re.compile(r"國\s*\d")
RE_DIRECTION = re.compile(r"[南北東西][向上下]")
RE_MILEAGE = re.compile(r"\d\s*[Kk](?![Mm])")
RE_EMPTY_BRACKETS = re.compile(r"\([\s,，、]*\)|（[\s,，、]*）|\[[\s,，、]*\]|【[\s,，、]*】|「[\s,，、]*」")

TOKENS = st.sampled_from([
    "國1", "國3", "國5", "國2", "國", "1", "北向", "南向", "東", "向", "北上", "汐五高架", "五楊高架", "高架", "平面",
    "96K", "39-41K", "15至24K", "106-100K", "30.5K", "K", "3km", "事故", "事", "故", "壅塞", "施工", "天候", "障礙",
    "車多", "散落物", "強風", "封閉", "車速30以下", "外側車道", "注意", "減速慢行", " ", "  ", "-", "至",
    "(", ")", "（", "）", "[", "]", "【", "】", "「", "」", ",", "，", "、",
])


@given(st.one_of(st.lists(TOKENS, max_size=10).map("".join), st.text(max_size=30)))
def test_summary_has_no_highway_direction_mileage_or_category_words(raw):
    out = summarize(norm_text(raw))
    assert not RE_HIGHWAY.search(out)
    assert not RE_DIRECTION.search(out)
    assert not RE_MILEAGE.search(out)
    for word in CATEGORY_WORDS:
        assert word not in out
    assert not RE_EMPTY_BRACKETS.search(out)  # CR-02：不含空括號
    assert out == out.strip()


def test_005_cr01_3_elevated_word_removed_as_level():
    """005 CR-01-3：「建國高架」不再保留，「高架」照層別詞去除（同 004 CR-03 之前，commit 14fe543）。"""
    assert summarize("國1建國高架北向15K 事故") == "建國"


# 006 CR-01（R-01）：原文字首的 TDX 類型標籤（後接空白）整體移除，其餘依基準規則
@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("交通壅塞 竹北出口壅塞請小心駕駛", "竹北出口請小心駕駛"),  # CR-01-1
        ("交通事故 353K外路肩事故請小心駕駛", "外路肩請小心駕駛"),  # CR-01-2
        ("交通壅塞 96-93K壅塞車速40以下", "車速 40 以下"),  # CR-01-3
        ("施工維護 164-163K外路肩施工請小心", "外路肩請小心"),  # CR-01-4
        ("散落物 106K內線散落物請小心駕駛", "內線散落物請小心駕駛"),  # CR-01-5 句中「散落物」保留
    ],
)
def test_006_cr01_type_label_prefix_removed(text, expected):
    assert summarize(text) == expected
    assert summarize(norm_text(text)) == expected  # 正式流程先經 norm_text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("國5南向26K 散落物 注意", "散落物"),  # CR-01-6 標籤不在字首
        ("內線散落物請小心", "內線散落物請小心"),  # CR-01-6 不在字首
        ("散落物請小心", "散落物請小心"),  # 字首但後面沒有空白 → 不移除
    ],
)
def test_006_cr01_6_label_not_at_start_or_without_space_unchanged(text, expected):
    assert summarize(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("32至34內2線施工", "內 2 線"),  # CR-02-5
        ("平面32-34K內2 線施工", "內 2 線"),  # CR-02-1 另一面看板
        ("10~12 外路肩施工", "外路肩"),
        ("10至12 2車道封閉", "2 車道封閉"),
        ("1-23車道封閉", "1-23 車道封閉"),  # CR-02-6 不回溯，區間不移除
    ],
)
def test_006_cr02_5_range_before_lane_word_removed(text, expected):
    assert summarize(text) == expected
    assert summarize(norm_text(text)) == expected


# ---------- 006 CR-03：改走句整段保留（R-03）----------

@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("平面67-69K外線 施工壅塞改走高架", "外線改走高架"),  # CR-03-2
        ("平面67-69K外線 施工壅塞改走汐五高架", "外線改走汐五高架"),  # CR-03-9
        ("平面67-69K外線 施工壅塞改走五楊高架", "外線改走五楊高架"),
        ("高架18-13K壅塞 改走平面", "改走平面"),
    ],
)
def test_006_cr03_detour_level_kept_in_summary(text, expected):
    assert summarize(text) == expected
    assert summarize(norm_text(text)) == expected


# ---------- 009 CR-03：「車道施工」不改寫成「車道封閉」（R-08）----------

@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("國3南向20-22K 內側車道施工", "內側車道"),  # CR-03-1
        ("國1北向108-107K 外側車道施工封閉", "外側車道封閉"),  # CR-03-2 原文有「封閉」者不變
        ("外側車道施工", "外側車道"),
        ("國1南向10K 施工", ""),  # 只寫「施工」者摘要為空字串（同基準）
    ],
)
def test_009_cr03_lane_work_not_rewritten_to_closure(text, expected):
    assert summarize(text) == expected
    assert summarize(norm_text(text)) == expected
