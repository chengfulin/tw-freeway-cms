"""008：agent 群組 /api/agent/v1 整合測試（US1～US5、SC-003）。

經 TestClient＋tests/integration/agent_support.py 組出即時資料與 FakeClock。驗收情境的測試名稱含情境編號
（us3_7…），其餘以 008 FR-nnn 標示。「通用檢查」（T009）、US1（T027）；其餘 story 的類別由後續任務加入。
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from tests.agent_places import AGENT_PLACES
from tests.contract.agent_contract import assert_agent_conforms
from tests.integration.agent_support import AgentTdxTransport, make_agent_client

CONDITIONS, PLACES = "/api/agent/v1/conditions", "/api/agent/v1/places"
# 各端點一組完整且合法的參數；通用檢查在其上加入錯誤，確認回的是通用檢查的錯誤
VALID = {CONDITIONS: [("highway", "1"), ("from", "10"), ("to", "20")], PLACES: [("name", "關西")]}
ENDPOINTS = [CONDITIONS, PLACES]


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    with make_agent_client(rate_limit_per_minute=100_000) as c:  # 同一測試 IP 的請求多，避免撞到限流
        yield c


def contract_path(endpoint: str) -> str:
    return endpoint.removeprefix("/api/agent/v1")


def assert_invalid(r, endpoint: str, fields: list[str]) -> dict:
    """400 INVALID_ARGUMENT、details.fields＝fields；格式恰為 {code, message, details} 且符合 008 契約。"""
    assert r.status_code == 400, r.text
    body = r.json()
    assert set(body) == {"code", "message", "details"}
    assert body["code"] == "INVALID_ARGUMENT"
    assert body["details"]["fields"] == fields
    assert isinstance(body["message"], str) and body["message"]
    assert_agent_conforms(body, contract_path(endpoint), 400)
    return body


class TestGenericChecks:
    """008 FR-007、FR-015（data-model §3.1／§3.2 步驟 1）：不認得的名稱 → 重複 → 空值或超過 20 字；一次只回一種錯誤。

    兩個端點皆適用；在完整且合法的參數上加入單一錯誤。200 回應帶 Cache-Control: no-store 的檢查留到 US1。"""

    @pytest.mark.parametrize("endpoint", ENDPOINTS)
    def test_us3_7_misspelled_parameter_rejected(self, client, endpoint: str) -> None:
        """US3-7：參數名稱拼錯（radius）→ 400，details.fields 指出該名稱，不會忽略後照常回應。"""
        body = assert_invalid(client.get(endpoint, params=[*VALID[endpoint], ("radius", "3")]), endpoint,
                              ["radius"])
        assert "radius" in body["message"]

    @pytest.mark.parametrize("endpoint", ENDPOINTS)
    def test_008_fr007_unknown_names_listed_in_order_of_appearance(self, client, endpoint: str) -> None:
        r = client.get(endpoint, params=[("zzz", "1"), *VALID[endpoint], ("aaa", "2")])
        assert_invalid(r, endpoint, ["zzz", "aaa"])

    @pytest.mark.parametrize("endpoint", ENDPOINTS)
    def test_008_fr007_unknown_name_case_sensitive(self, client, endpoint: str) -> None:
        """參數名稱依契約大小寫；Highway 不等於 highway。"""
        assert_invalid(client.get(endpoint, params=[*VALID[endpoint], ("Highway", "1")]), endpoint, ["Highway"])

    def test_008_fr007_web_only_parameter_unknown_to_agent(self, client) -> None:
        """places 不認得 conditions 的 from；conditions 不認得 places 的 name、km。"""
        assert_invalid(client.get(PLACES, params=[*VALID[PLACES], ("from", "1")]), PLACES, ["from"])
        assert_invalid(client.get(CONDITIONS, params=[*VALID[CONDITIONS], ("name", "x"), ("km", "1")]), CONDITIONS,
                       ["name", "km"])

    @pytest.mark.parametrize(("endpoint", "dup"), [(CONDITIONS, "from"), (CONDITIONS, "highway"), (PLACES, "name")])
    def test_008_fr007_duplicate_parameter(self, client, endpoint: str, dup: str) -> None:
        """重複的參數（from=1&from=2）→ fields 為重複者；不取最後一個照常回應。"""
        params = [*VALID[endpoint], (dup, "2")]
        assert_invalid(client.get(endpoint, params=params), endpoint, [dup])

    def test_008_fr007_duplicate_with_same_value_still_rejected(self, client) -> None:
        assert_invalid(client.get(CONDITIONS, params=[*VALID[CONDITIONS], ("to", "20")]), CONDITIONS, ["to"])

    @pytest.mark.parametrize(("endpoint", "name"), [(CONDITIONS, "from"), (CONDITIONS, "highway"), (PLACES, "name")])
    @pytest.mark.parametrize("value", ["", "   ", "\t"])
    def test_008_fr007_empty_value(self, client, endpoint: str, name: str, value: str) -> None:
        """空字串或只有空白（去頭尾空白後為空）→ fields 為該參數。"""
        params = [(k, value if k == name else v) for k, v in VALID[endpoint]]
        assert_invalid(client.get(endpoint, params=params), endpoint, [name])

    def test_008_fr007_empty_value_for_optional_parameter(self, client) -> None:
        """選填參數給了空值也算錯（direction=）。"""
        assert_invalid(client.get(CONDITIONS, params=[*VALID[CONDITIONS], ("direction", "")]), CONDITIONS,
                       ["direction"])

    @pytest.mark.parametrize(("endpoint", "name"), [(CONDITIONS, "to"), (PLACES, "name")])
    def test_008_fr007_value_longer_than_20_chars(self, client, endpoint: str, name: str) -> None:
        """去頭尾空白後超過 20 字 → fields 為該參數（以字元計，中文一字算一字）。"""
        params = [(k, "台" * 21 if k == name else v) for k, v in VALID[endpoint]]
        assert_invalid(client.get(endpoint, params=params), endpoint, [name])

    def test_008_fr007_length_counted_after_trimming(self, client) -> None:
        """20 字加頭尾空白不算超過：通用檢查放行（名稱查無結果屬 US5-4 的 200，由 US5 驗證）。"""
        r = client.get(PLACES, params=[("name", "  " + "台" * 20 + "  ")])
        assert r.status_code != 404, "agent 路由尚未掛上"
        assert not (r.status_code == 400 and r.json()["details"].get("fields") == ["name"]), r.text

    @pytest.mark.parametrize("endpoint", ENDPOINTS)
    def test_008_fr007_only_first_kind_of_error_returned(self, client, endpoint: str) -> None:
        """同時有不認得、重複、空值：只回不認得的錯誤；去掉後只回重複；再去掉後只回空值。"""
        first, *rest = VALID[endpoint]
        unknown, dup, empty = ("radius", "3"), (first[0], first[1]), (first[0], "")
        assert_invalid(client.get(endpoint, params=[unknown, first, dup, *rest]), endpoint, ["radius"])
        assert_invalid(client.get(endpoint, params=[first, dup, *rest]), endpoint, [first[0]])
        assert_invalid(client.get(endpoint, params=[empty, *rest]), endpoint, [first[0]])

    @pytest.mark.parametrize("endpoint", ENDPOINTS)
    def test_008_fr015_error_has_no_store_and_error_format(self, client, endpoint: str) -> None:
        r = client.get(endpoint, params=[*VALID[endpoint], ("radius", "3")])
        assert r.status_code == 400
        assert r.headers["cache-control"] == "no-store"
        assert r.headers["content-type"].startswith("application/json")


# ---------- US1：以里程範圍查一段路 ----------

def get_conditions(transport: AgentTdxTransport, params: list[tuple[str, str]]) -> dict:
    """以該 transport 組 client 查 conditions；斷言 200、Cache-Control: no-store（FR-016）、符合 008 契約。"""
    with make_agent_client(transport, rate_limit_per_minute=100_000) as c:
        r = c.get(CONDITIONS, params=params)
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert_agent_conforms(body, "/conditions", 200)
    assert body["data"]["source"] == "交通部運輸資料流通服務平臺（TDX）"
    return body


def spans(body: dict) -> list[tuple[str, float, float]]:
    return [(e["category"], e["kmFrom"], e["kmTo"]) for e in body["events"]]


def us1_1_transport() -> AgentTdxTransport:
    """國 5 南向 45–50K 外線施工（兩面看板）與 51–53K 內側封閉。"""
    t = AgentTdxTransport()
    t.board("5", "S", 44.0, "國5 南向45-50K外線施工 請小心駕駛")
    t.board("5", "S", 44.5, "施工維護 45-50K外線施工請小心駕駛")
    t.board("5", "S", 50.5, "51-53K內側封閉")
    return t


class TestUS1Range:
    """US1：以里程範圍查一段路（008 FR-001、FR-008～FR-013）。"""

    def test_us1_1_disjoint_segments_split(self) -> None:
        """US1-1：查國 5、40 到 53、南向 → 兩件 work（45→50、51→53），「內側封閉」只在後者。"""
        body = get_conditions(us1_1_transport(), [("highway", "5"), ("from", "40"), ("to", "53"), ("direction", "S")])
        assert body["query"] == {"highway": "5", "directions": ["S"], "km": [40, 53], "near": ["宜蘭", "蘇澳"]}
        assert spans(body) == [("work", 45, 50), ("work", 51, 53)]
        first, second = body["events"]
        assert not any("內側封閉" in t for t in first["texts"])
        assert second["texts"] == ["51-53K內側封閉"]
        assert (first["boards"], first["near"], second["near"]) == (2, ["羅東"], ["蘇澳"])
        assert body["messages"] == []

    def test_us1_2_outside_range_excluded(self) -> None:
        """US1-2：同一資料查國 5、0 到 30、南向 → 不含上述兩件。"""
        body = get_conditions(us1_1_transport(), [("highway", "5"), ("from", "0"), ("to", "30"), ("direction", "S")])
        assert body["events"] == [] and body["messages"] == []

    def test_us1_3_swapped_ends_same_result(self) -> None:
        """US1-3：北向 108→107K 一件施工；起迄 107 到 108 與 108 到 107 結果相同，query.km 皆為 [107, 108]。"""
        t = AgentTdxTransport()
        t.board("1", "N", 110.0, "北向 108-107K 內線施工")
        a = get_conditions(t, [("highway", "1"), ("from", "107"), ("to", "108")])
        b = get_conditions(t, [("highway", "1"), ("from", "108"), ("to", "107")])
        assert a == b
        assert a["query"]["km"] == [107, 108]
        assert spans(a) == [("work", 108, 107)]

    def test_us1_4_no_direction_returns_both(self) -> None:
        """US1-4：只給里程、沒給方向 → 兩個方向，query.directions 列出實際查的方向（遞減在前）。"""
        t = AgentTdxTransport()
        t.board("1", "N", 110.0, "北向 108-107K 內線施工")
        t.board("1", "S", 100.0, "南向 105-106K 外線施工")
        body = get_conditions(t, [("highway", "1"), ("from", "100"), ("to", "110")])
        assert body["query"]["directions"] == ["N", "S"]
        assert {e["direction"] for e in body["events"]} == {"N", "S"}
        w = get_conditions(AgentTdxTransport(), [("highway", "2"), ("from", "0"), ("to", "10")])
        assert w["query"]["directions"] == ["W", "E"]

    def test_us1_5_direction_null_event_in_single_direction_query(self) -> None:
        """US1-5：方向為雙向的事件，指定單一方向查詢仍列入，direction 為 null。"""
        t = AgentTdxTransport()
        t.board("5", "S", 18.0, "國5 雙向20K 施工")
        for d in ("N", "S"):
            body = get_conditions(t, [("highway", "5"), ("from", "15"), ("to", "25"), ("direction", d)])
            assert [(e["direction"], e["kmFrom"]) for e in body["events"]] == [(None, 20)]

    def test_us1_6_message_located_by_text_place(self) -> None:
        """US1-6：30K 看板「某入口封閉」，入口 34K，查 33 到 35 → messages 有一筆，placeKm 34、boardKm 含 30。"""
        t = AgentTdxTransport(places={**AGENT_PLACES, "3": {**AGENT_PLACES["3"], "土城": 34.0}})
        t.board("3", "S", 30.0, "土城入口封閉")
        body = get_conditions(t, [("highway", "3"), ("from", "33"), ("to", "35")])
        assert body["events"] == []
        assert body["messages"] == [{"category": "work", "direction": "S", "text": "土城入口封閉", "boardKm": [30],
                                     "placeKm": 34, "aboutRoad": None}]

    def test_us1_7_empty_range(self) -> None:
        """US1-7：範圍內沒有任何事件與訊息 → 200，events 與 messages 為空陣列。"""
        body = get_conditions(us1_1_transport(), [("highway", "1"), ("from", "200"), ("to", "220")])
        assert body["events"] == [] and body["messages"] == []

    @pytest.mark.parametrize(("direction", "rows", "expected"), [
        ("N", [(125.0, "北向 115-113K 內線施工"), (125.0, "北向 110-108K 壅塞"), (125.0, "北向 120-118K 壅塞")],
         [("congestion", 120, 118), ("congestion", 110, 108), ("work", 115, 113)]),
        ("S", [(100.0, "南向 113-115K 內線施工"), (100.0, "南向 118-120K 壅塞"), (100.0, "南向 108-110K 壅塞")],
         [("congestion", 108, 110), ("congestion", 118, 120), ("work", 113, 115)]),
    ])
    def test_us1_8_order(self, direction: str, rows: list[tuple[float, str]], expected: list) -> None:
        """US1-8：一施工兩壅塞、查單一方向 → 壅塞在前；北向由大到小、南向由小到大。"""
        t = AgentTdxTransport()
        for km, text in rows:
            t.board("1", direction, km, text)
        body = get_conditions(t, [("highway", "1"), ("from", "100"), ("to", "130"), ("direction", direction)])
        assert spans(body) == expected

    def test_us1_9_texts_capped(self) -> None:
        """US1-9：6 則不同原文 → texts 5 則、涵蓋範圍最大者第一；boards 計入全部看板。"""
        t = AgentTdxTransport()
        texts = ["南向 44-46K 施工中", "南向 42-48K 施工", "南向 45-45.5K 施工", "南向 40-50K 外線施工",
                 "南向 43-47K 施工 慢行", "南向 41-49K 外線施工 請小心", "南向 40-50K 外線施工"]
        for i, text in enumerate(texts):
            t.board("3", "S", 39.0 + i / 10, text)
        body = get_conditions(t, [("highway", "3"), ("from", "30"), ("to", "60"), ("direction", "S")])
        (event,) = body["events"]
        assert event["texts"] == ["南向 40-50K 外線施工", "南向 41-49K 外線施工 請小心", "南向 42-48K 施工",
                                  "南向 43-47K 施工 慢行", "南向 44-46K 施工中"]
        assert event["boards"] == 7

    @pytest.mark.parametrize(("second", "expected"), [
        ("南向 50-53K 施工", [("work", 45, 53)]),
        ("南向 50.1-53K 施工", [("work", 45, 50), ("work", 50.1, 53)]),
    ])
    def test_us1_10_touching_merges_gap_splits(self, second: str, expected: list) -> None:
        """US1-10：同方向 45–50K 與 50–53K 併為一件 45→53；後者為 50.1–53K 則分開。"""
        t = AgentTdxTransport()
        t.board("3", "S", 40.0, "南向 45-50K 施工", second)
        body = get_conditions(t, [("highway", "3"), ("from", "40"), ("to", "60")])
        assert spans(body) == expected

    def test_008_fr008_query_near_and_data(self) -> None:
        """query.near 為起迄各自最近的交流道（相同時 1 個）；data.time 為即時資料時間（+08:00）。"""
        body = get_conditions(AgentTdxTransport(), [("highway", "1"), ("from", "10"), ("to", "40")])
        assert body["query"] == {"highway": "1", "directions": ["N", "S"], "km": [10, 40], "near": ["汐止", "林口"]}
        assert body["data"] == {"time": "2026-12-12T08:43:00+08:00", "stale": False,
                                "source": "交通部運輸資料流通服務平臺（TDX）"}
        point = get_conditions(AgentTdxTransport(), [("highway", "1"), ("from", "41.5"), ("to", "41.5")])
        assert point["query"]["near"] == ["林口"]
