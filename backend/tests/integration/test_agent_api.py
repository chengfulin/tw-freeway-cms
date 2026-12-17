"""008：agent 群組 /api/agent/v1 整合測試（US1～US5、SC-003）。

經 TestClient＋tests/integration/agent_support.py 組出即時資料與 FakeClock。驗收情境的測試名稱含情境編號
（us3_7…），其餘以 008 FR-nnn 標示。依類別分組：通用檢查、US1、US2、US3、SC-003、US5、US4。
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.infrastructure.clock import FakeClock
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
        """20 字加頭尾空白不算超過：通用檢查放行，名稱查無結果 → 200、places 為空（US5-4）。"""
        r = client.get(PLACES, params=[("name", "  " + "台" * 20 + "  ")])
        assert r.status_code == 200, r.text
        assert r.json()["places"] == []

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


# ---------- US2：以交流道名稱查詢 ----------

def us2_transport() -> AgentTdxTransport:
    """國 1 汐止到林口之間南北向各一件施工（南向 20–22K、北向 25→23K），國 1 台中附近一件南向壅塞。"""
    t = AgentTdxTransport()
    t.board("1", "S", 18.0, "南向 20-22K 外線施工")
    t.board("1", "N", 27.0, "北向 25-23K 內線施工")
    t.board("1", "S", 175.0, "南向 177-179K 壅塞")
    return t


def directions_of(body: dict) -> list[str | None]:
    return [e["direction"] for e in body["events"]]


class TestUS2Names:
    """US2：以交流道名稱查詢（008 FR-002～FR-006、FR-008、FR-009）。地點里程見 tests/agent_places.py。"""

    def test_us2_1_names_infer_highway_and_direction(self) -> None:
        """US2-1：汐止到林口、不指定國道 → highway 1、directions ["S"]、km [10.5, 41.5]；只回南向事件。"""
        body = get_conditions(us2_transport(), [("from", "汐止"), ("to", "林口")])
        assert body["query"] == {"highway": "1", "directions": ["S"], "km": [10.5, 41.5], "near": ["汐止", "林口"]}
        assert spans(body) == [("work", 20, 22)]

    def test_us2_2_swapped_names_reverse_direction(self) -> None:
        """US2-2：起迄對調 → directions ["N"]、km 不變；只回北向事件。"""
        body = get_conditions(us2_transport(), [("from", "林口"), ("to", "汐止")])
        assert body["query"] == {"highway": "1", "directions": ["N"], "km": [10.5, 41.5], "near": ["汐止", "林口"]}
        assert spans(body) == [("work", 25, 23)]

    def test_us2_3_names_with_both_directions(self) -> None:
        """US2-3：另外指定查雙向 → 兩個方向。"""
        body = get_conditions(us2_transport(), [("from", "汐止"), ("to", "林口"), ("direction", "both")])
        assert body["query"]["directions"] == ["N", "S"]
        assert sorted(directions_of(body)) == ["N", "S"]

    @pytest.mark.parametrize("params", [
        [("from", "林口"), ("to", "50")],
        [("highway", "1"), ("from", "林口"), ("to", "50")],
        [("from", "50"), ("to", "林口")],
    ])
    def test_us2_4_name_and_km_mixed(self, params: list[tuple[str, str]]) -> None:
        """US2-4：一端林口、一端里程 50，不論有沒有指定國 1 → highway 1、雙向（不推定方向）。"""
        body = get_conditions(us2_transport(), params)
        assert body["query"] == {"highway": "1", "directions": ["N", "S"], "km": [41.5, 50], "near": ["林口"]}

    def test_us2_5_at_with_radius(self) -> None:
        """US2-5：以台中（178.6K）為中心、半徑 5 查國 1 → km [173.6, 183.6]、雙向。"""
        body = get_conditions(us2_transport(), [("highway", "1"), ("at", "台中"), ("radiusKm", "5")])
        assert body["query"] == {"highway": "1", "directions": ["N", "S"], "km": [173.6, 183.6], "near": ["台中"]}
        assert spans(body) == [("congestion", 177, 179)]

    def test_008_fr002_at_default_radius(self) -> None:
        body = get_conditions(us2_transport(), [("highway", "1"), ("at", "台中")])
        assert body["query"]["km"] == [175.6, 181.6]

    @pytest.mark.parametrize("name", ["臺中", "台中交流道"])
    @pytest.mark.parametrize("highway", [[("highway", "1")], []])
    def test_us2_6_name_spellings_same_result(self, name: str, highway: list[tuple[str, str]]) -> None:
        """US2-6：「臺中」「台中交流道」與「台中」結果相同（指定或省略國道皆然）。"""
        t = us2_transport()
        want = get_conditions(t, [("highway", "1"), ("at", "台中")])
        assert get_conditions(t, [*highway, ("at", name)]) == want

    def test_us2_7_range_clipped_to_highway_end(self) -> None:
        """US2-7：國 5 為 0–54.3，查南向 50 到 60 → 200，km [50, 54.3]。"""
        body = get_conditions(us2_transport(), [("highway", "5"), ("from", "50"), ("to", "60"), ("direction", "S")])
        assert body["query"] == {"highway": "5", "directions": ["S"], "km": [50, 54.3], "near": ["羅東", "蘇澳"]}

    def test_us2_8_km_notations_same_result(self) -> None:
        """US2-8：33.5、33.5K、33.5 k、33K+500 四者結果相同（+ 由 httpx 編碼為 %2B）。"""
        t = AgentTdxTransport()
        t.board("3", "S", 32.0, "南向 34-35K 外線施工")
        bodies = [get_conditions(t, [("highway", "3"), ("from", v), ("to", "35")])
                  for v in ("33.5", "33.5K", "33.5 k", "33K+500")]
        assert all(b == bodies[0] for b in bodies)
        assert bodies[0]["query"] == {"highway": "3", "directions": ["N", "S"], "km": [33.5, 35],
                                      "near": ["安坑", "中和"]}
        assert spans(bodies[0]) == [("work", 34, 35)]


# ---------- US3：參數有誤時能自行修正 ----------

Params = list[tuple[str, str]]


def assert_error_response(r, code: str) -> dict:
    """400、指定 code、格式恰為 {code, message, details}、符合 008 契約、Cache-Control: no-store。"""
    assert r.status_code == 400, r.text
    body = r.json()
    assert set(body) == {"code", "message", "details"}
    assert body["code"] == code, body
    assert isinstance(body["message"], str) and body["message"]
    assert r.headers["cache-control"] == "no-store"
    assert_agent_conforms(body, "/conditions", 400)
    return body


def without(params: Params, *names: str) -> Params:
    return [(k, v) for k, v in params if k not in names]


def replaced(params: Params, name: str, value: str) -> Params:
    return [(k, value if k == name else v) for k, v in params]


class TestUS3Errors:
    """US3：參數有誤時能自行修正（008 FR-002～FR-005、FR-015；data-model §3.1）。地點里程見 tests/agent_places.py。"""

    def test_us3_1_name_on_several_highways(self, client) -> None:
        """US3-1：以「新竹系統」為中心、不指定國道 → HIGHWAY_REQUIRED，candidates 列出各國道符合的名稱。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("at", "新竹系統")]), "HIGHWAY_REQUIRED")
        assert body["details"] == {"candidates": {"1": ["新竹系統"], "3": ["新竹系統"]}}

    def test_us3_2_km_only_without_highway(self, client) -> None:
        """US3-2：只給里程、沒給國道 → HIGHWAY_REQUIRED。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("from", "10"), ("to", "20")]),
                                     "HIGHWAY_REQUIRED")
        assert body["details"] == {"candidates": {}}

    def test_us3_3_ambiguous_name(self, client) -> None:
        """US3-3：查國 1「中壢轉接」→ PLACE_AMBIGUOUS，candidates 為兩個名稱。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("highway", "1"), ("at", "中壢轉接")]),
                                     "PLACE_AMBIGUOUS")
        assert body["details"] == {"name": "中壢轉接", "candidates": ["中壢轉接一", "中壢轉接二"]}

    def test_us3_4_name_on_other_highway(self, client) -> None:
        """US3-4：查國 1「大溪」→ PLACE_NOT_FOUND，places 指出它在國 3。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("highway", "1"), ("at", "大溪")]),
                                     "PLACE_NOT_FOUND")
        assert body["details"] == {"places": [{"name": "大溪", "foundOn": {"3": ["大溪"]}}]}

    @pytest.mark.parametrize("params", [[("highway", "5"), ("at", "60")],
                                        [("highway", "5"), ("from", "60"), ("to", "70")]])
    def test_us3_5_km_out_of_range(self, client, params: Params) -> None:
        """US3-5：國 5（0–54.3）以 60 為中心，或 60 到 70 → KM_OUT_OF_RANGE，km 60、range [0, 54.3]。"""
        body = assert_error_response(client.get(CONDITIONS, params=params), "KM_OUT_OF_RANGE")
        assert body["details"] == {"km": 60, "range": [0, 54.3]}

    def test_us3_6_direction_not_on_highway(self, client) -> None:
        """US3-6：國 2 指定 N → INVALID_ARGUMENT，allowed 為 ["W", "E"]。"""
        params = [("highway", "2"), ("from", "0"), ("to", "10"), ("direction", "N")]
        body = assert_error_response(client.get(CONDITIONS, params=params), "INVALID_ARGUMENT")
        assert body["details"] == {"fields": ["direction"], "allowed": ["W", "E"]}

    def test_us3_8_names_on_different_highways(self, client) -> None:
        """US3-8：坪林到林口、不指定國道 → PLACE_NOT_FOUND，places 分別列出兩者所在的國道。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("from", "坪林"), ("to", "林口")]),
                                     "PLACE_NOT_FOUND")
        assert body["details"] == {"places": [{"name": "坪林", "foundOn": {"5": ["坪林交控"]}},
                                              {"name": "林口", "foundOn": {"1": ["林口"]}}]}

    def test_us3_9_direction_error_reported_before_name(self, client) -> None:
        """US3-9：國 2、方向 N、不存在的名稱 → 只回方向的錯誤。"""
        params = [("highway", "2"), ("from", "不存在的地點"), ("to", "10"), ("direction", "N")]
        body = assert_error_response(client.get(CONDITIONS, params=params), "INVALID_ARGUMENT")
        assert body["details"]["fields"] == ["direction"]

    @pytest.mark.parametrize(("params", "fields"), [
        ([("highway", "1"), ("from", "10")], ["to"]),
        ([("highway", "1"), ("to", "10")], ["from"]),
        ([("highway", "1")], ["from", "to", "at"]),
        ([("highway", "1"), ("radiusKm", "3")], ["from", "to", "at"]),
        ([("highway", "1"), ("at", "10"), ("from", "5")], ["at", "from"]),
        ([("highway", "1"), ("to", "5"), ("at", "10")], ["at", "to"]),
        ([("highway", "1"), ("from", "5"), ("to", "10"), ("radiusKm", "3")], ["radiusKm"]),
        ([("highway", "1"), ("from", "5"), ("radiusKm", "3")], ["radiusKm"]),
    ])
    def test_us3_10_combination_fields(self, client, params: Params, fields: list[str]) -> None:
        """US3-10：參數組合錯誤 → INVALID_ARGUMENT，fields 依序列出缺少或衝突的參數。"""
        assert_invalid(client.get(CONDITIONS, params=params), CONDITIONS, fields)

    @pytest.mark.parametrize(("name", "value"), [("highway", "4"), ("radiusKm", "0"), ("radiusKm", "abc"),
                                                 ("from", "-5"), ("from", "33-35")])
    def test_us3_11_invalid_values(self, client, name: str, value: str) -> None:
        """US3-11：其餘參數完整且合法、單一參數值不合法 → fields 為該參數（空值、過長、重複見 TestGenericChecks）。"""
        base = ([("highway", "1"), ("at", "10"), ("radiusKm", "3")] if name == "radiusKm"
                else [("highway", "1"), ("from", "10"), ("to", "20")])
        body = assert_invalid(client.get(CONDITIONS, params=replaced(base, name, value)), CONDITIONS, [name])
        if name == "highway":
            assert body["details"]["allowed"] == ["1", "2", "3", "5"]

    def test_us3_r16_unencoded_plus_in_url(self, client) -> None:
        """008 FR-003，quickstart §4「+ 未編碼」：網址寫 from=33K+500 → 服務端收到 33K 500 → 400，fields ["from"]，
        message 提示 %2B；改寫成 %2B 即 200。"""
        body = assert_invalid(client.get(CONDITIONS + "?highway=3&from=33K+500&to=35"), CONDITIONS, ["from"])
        assert "%2B" in body["message"] and "+ 須編碼" in body["message"]
        assert client.get(CONDITIONS + "?highway=3&from=33K%2B500&to=35").status_code == 200
        # 訊息建議的 33.5K 不含須編碼的字元，不論以何種方式送出都可用
        assert "33.5K" in body["message"] and "33K%2B500" not in body["message"]
        assert client.get(CONDITIONS + "?highway=3&from=33.5K&to=35").status_code == 200

    def test_us3_fr003_fullwidth_digits_are_names(self, client) -> None:
        """全形數字不是里程，視為名稱 → 查無地點。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("highway", "1"), ("from", "１０"),
                                                                    ("to", "20")]), "PLACE_NOT_FOUND")
        assert body["details"] == {"places": [{"name": "１０", "foundOn": {}}]}


def _fix_highway_required(params: Params, d: dict) -> Params:
    return [("highway", sorted(d["candidates"])[0]), *params]


def _fix_ambiguous(params: Params, d: dict) -> Params:
    return [(k, d["candidates"][0] if v == d["name"] else v) for k, v in params]


def _fix_not_found(params: Params, d: dict) -> Params:
    (place,) = d["places"]
    hw, names = next(iter(place["foundOn"].items()))
    return [(k, hw if k == "highway" else names[0] if v == place["name"] else v) for k, v in params]


def _fix_out_of_range(params: Params, d: dict) -> Params:
    """超出的一端改為較近的國道端點。"""
    lo, hi = d["range"]
    edge = str(hi if d["km"] > hi else lo)
    return [(k, edge if k in ("from", "at") else v) for k, v in params]


def _fix_allowed(params: Params, d: dict) -> Params:
    (field,) = d["fields"]
    return replaced(params, field, d["allowed"][0])


# SC-003：(錯誤查詢, code, 依 details 或 message 組出的下一次查詢)；fields 型的修正寫的是 message 指示的動作
SC003_CASES: list[tuple[str, Params, str, object]] = [
    ("highway_required_3d", [("at", "新竹系統")], "HIGHWAY_REQUIRED", _fix_highway_required),
    ("place_ambiguous", [("highway", "1"), ("at", "中壢轉接")], "PLACE_AMBIGUOUS", _fix_ambiguous),
    ("place_not_found_5b", [("highway", "1"), ("at", "大溪")], "PLACE_NOT_FOUND", _fix_not_found),
    ("km_out_of_range_6a", [("highway", "5"), ("from", "60"), ("to", "70")], "KM_OUT_OF_RANGE", _fix_out_of_range),
    ("km_out_of_range_6b", [("highway", "5"), ("at", "60")], "KM_OUT_OF_RANGE", _fix_out_of_range),
    ("invalid_highway_3a", [("highway", "4"), ("from", "10"), ("to", "20")], "INVALID_ARGUMENT", _fix_allowed),
    ("invalid_direction_4a", [("highway", "2"), ("from", "0"), ("to", "10"), ("direction", "N")],
     "INVALID_ARGUMENT", _fix_allowed),
    ("unknown_param_1a", [("highway", "1"), ("at", "台中"), ("radius", "5")], "INVALID_ARGUMENT",
     lambda p, d: without(p, *d["fields"])),
    ("duplicate_1b", [("highway", "1"), ("from", "10"), ("from", "12"), ("to", "20")], "INVALID_ARGUMENT",
     lambda p, d: [*without(p, *d["fields"]), (d["fields"][0], "10")]),
    ("too_long_1c", [("highway", "1"), ("from", "台" * 21), ("to", "20")], "INVALID_ARGUMENT",
     lambda p, d: replaced(p, d["fields"][0], "10")),
    ("at_with_from_2a", [("highway", "1"), ("at", "10"), ("from", "5")], "INVALID_ARGUMENT",
     lambda p, d: without(p, *d["fields"][1:])),
    ("no_range_2b", [("highway", "1")], "INVALID_ARGUMENT", lambda p, d: [*p, ("at", "10")]),
    ("radius_without_at_2c", [("highway", "1"), ("from", "5"), ("to", "10"), ("radiusKm", "3")], "INVALID_ARGUMENT",
     lambda p, d: without(p, *d["fields"])),
    ("missing_to_2d", [("highway", "1"), ("from", "10")], "INVALID_ARGUMENT",
     lambda p, d: [*p, (d["fields"][0], "20")]),
    ("km_notation_2e", [("highway", "3"), ("from", "33K 500"), ("to", "35")], "INVALID_ARGUMENT",
     lambda p, d: replaced(p, d["fields"][0], "33K+500")),
    ("radius_2f", [("highway", "1"), ("at", "10"), ("radiusKm", "0")], "INVALID_ARGUMENT",
     lambda p, d: replaced(p, d["fields"][0], "3")),
]


class TestSC003SelfCorrection:
    """SC-003：每一種錯誤只憑該次回應即可修正——把 details 的候選名稱、國道、可用值或範圍端點代回，或照 message
    補上、移除、改正 fields 所列參數，下一次回 200。"""

    @pytest.mark.parametrize(("bad", "code", "fix"), [c[1:] for c in SC003_CASES], ids=[c[0] for c in SC003_CASES])
    def test_us3_sc_003_fix_from_response(self, client, bad: Params, code: str, fix) -> None:
        r = client.get(CONDITIONS, params=bad)
        body = assert_error_response(r, code)
        if "fields" in body["details"]:
            assert all(f in body["message"] for f in body["details"]["fields"]), body["message"]
        nxt = fix(bad, body["details"])
        r2 = client.get(CONDITIONS, params=nxt)
        assert r2.status_code == 200, (nxt, r2.text)

    def test_us3_sc_003_km_only_message_mentions_highway(self, client) -> None:
        """例外一：只給里程、沒給國道 → message 含「國道」。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("from", "10"), ("to", "20")]),
                                     "HIGHWAY_REQUIRED")
        assert "國道" in body["message"]

    def test_us3_sc_003_names_on_different_highways_message_names_both(self, client) -> None:
        """例外二：起迄名稱不在同一條國道 → message 含兩個名稱。"""
        body = assert_error_response(client.get(CONDITIONS, params=[("from", "坪林"), ("to", "林口")]),
                                     "PLACE_NOT_FOUND")
        assert "坪林" in body["message"] and "林口" in body["message"]

    @pytest.mark.parametrize("highway", ["1", "2", "3"])
    def test_us3_sc_003_names_on_different_highways_with_highway_given(self, client, highway: str) -> None:
        """指定國道、但沒有一條國道同時有起迄名稱 → 一次指出兩者各在哪條國道，不會建議改查另一條而來回循環。"""
        body = assert_error_response(
            client.get(CONDITIONS, params=[("highway", highway), ("from", "大溪"), ("to", "林口")]), "PLACE_NOT_FOUND")
        assert body["details"] == {"places": [{"name": "大溪", "foundOn": {"3": ["大溪"]}},
                                              {"name": "林口", "foundOn": {"1": ["林口"]}}]}
        assert "大溪" in body["message"] and "林口" in body["message"] and "可改查" not in body["message"]

    @pytest.mark.parametrize("params", [[("highway", "1"), ("from", "10")], [("highway", "4"), ("at", "3")],
                                        [("highway", "1"), ("at", "3"), ("radiusKm", "0")], [("at", "3")],
                                        [("highway", "2"), ("at", "3"), ("direction", "N")]])
    def test_us3_argument_error_is_400_without_static_data(self, params: Params) -> None:
        """FR-015：不需要地點表就能判定的參數錯誤，靜態資料從未取得時仍回 400；參數正確時才是 503。"""
        transport = AgentTdxTransport()
        transport.fail("section", "cms_static", "vd_static")
        with make_agent_client(transport) as c:
            assert c.get(CONDITIONS, params=params).status_code == 400
            assert c.get(CONDITIONS, params=[("highway", "1"), ("at", "3")]).status_code == 503


# ---------- US5：交流道與里程互查 ----------

SOURCE = "交通部運輸資料流通服務平臺（TDX）"


def places_ok(c: TestClient, params: Params) -> list[dict]:
    """查 places：斷言 200、Cache-Control: no-store、符合 008 契約、頂層 source 為 TDX 標示；回傳 places。"""
    r = c.get(PLACES, params=params)
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert set(body) == {"places", "source"}
    assert body["source"] == SOURCE
    assert_agent_conforms(body, "/places", 200)
    assert all(set(p) == {"highway", "name", "km"} for p in body["places"])
    return body["places"]


def places_error(c: TestClient, params: Params, code: str) -> dict:
    """400、指定 code、格式恰為 {code, message, details}、符合 008 契約 places 的 400、Cache-Control: no-store。"""
    r = c.get(PLACES, params=params)
    assert r.status_code == 400, r.text
    body = r.json()
    assert set(body) == {"code", "message", "details"}
    assert body["code"] == code, body
    assert isinstance(body["message"], str) and body["message"]
    assert r.headers["cache-control"] == "no-store"
    assert_agent_conforms(body, "/places", 400)
    return body


class TestUS5Places:
    """US5：交流道與里程互查（008 FR-019；data-model §3.2、§6）。地點里程見 tests/agent_places.py。"""

    def test_us5_1_name_on_two_highways(self, client) -> None:
        """US5-1：「新竹系統」、不指定國道 → 兩筆：國 1 的 99.4K 與國 3 的 100.8K。"""
        assert places_ok(client, [("name", "新竹系統")]) == [{"highway": "1", "name": "新竹系統", "km": 99.4},
                                                             {"highway": "3", "name": "新竹系統", "km": 100.8}]

    def test_us5_2_name_includes_service_area(self, client) -> None:
        """US5-2：「關西」→ 關西服務區與關西兩筆，依里程。"""
        assert places_ok(client, [("name", "關西")]) == [{"highway": "3", "name": "關西服務區", "km": 76.2},
                                                         {"highway": "3", "name": "關西", "km": 79.3}]

    def test_us5_3_km_lists_previous_and_next_interchange(self, client) -> None:
        """US5-3：國 3、33K → 前一個安坑 31.1、後一個中和 35.9。"""
        assert places_ok(client, [("highway", "3"), ("km", "33")]) == [
            {"highway": "3", "name": "安坑", "km": 31.1}, {"highway": "3", "name": "中和", "km": 35.9}]

    def test_us5_3_km_excludes_service_area_and_transfer(self, client) -> None:
        """US5-3：前後交流道不含服務區（國 3 77K 跳過關西服務區）與轉接道（國 1 59K 跳過中壢轉接一、二）。"""
        assert places_ok(client, [("highway", "3"), ("km", "77")]) == [
            {"highway": "3", "name": "大溪", "km": 62.7}, {"highway": "3", "name": "關西", "km": 79.3}]
        assert places_ok(client, [("highway", "1"), ("km", "59")]) == [
            {"highway": "1", "name": "林口", "km": 41.5}, {"highway": "1", "name": "新竹系統", "km": 99.4}]

    def test_us5_3_km_at_highway_end_lists_one(self, client) -> None:
        """端點外側沒有交流道時只列一個；km 格式同 FR-003（33K+500、K）。"""
        assert places_ok(client, [("highway", "5"), ("km", "54.3K")]) == [
            {"highway": "5", "name": "蘇澳", "km": 54.3}]
        assert places_ok(client, [("highway", "3"), ("km", "33K+500")]) == [
            {"highway": "3", "name": "安坑", "km": 31.1}, {"highway": "3", "name": "中和", "km": 35.9}]

    @pytest.mark.parametrize("params", [[("name", "不存在")], [("name", "新竹系統"), ("highway", "2")]])
    def test_us5_4_no_match_is_200_empty(self, client, params: Params) -> None:
        """US5-4：沒有名稱符合 → 200、places 為空陣列。"""
        assert places_ok(client, params) == []

    def test_us5_name_normalized(self, client) -> None:
        """FR-019：「臺」視同「台」、去結尾「交流道」。"""
        assert places_ok(client, [("name", "臺中交流道")]) == [{"highway": "1", "name": "台中", "km": 178.6}]

    @pytest.mark.parametrize("extra", [[], [("highway", "5")]])
    def test_us5_4_name_empty_after_trimming(self, client, extra: Params) -> None:
        """US5-4、FR-019：name 為「交流道」（去尾後沒有可比對的文字）→ 200、places 為空。"""
        assert places_ok(client, [("name", "交流道"), *extra]) == []

    @pytest.mark.parametrize("params", [[("name", "a"), ("km", "3")], [("highway", "1"), ("km", "abc")],
                                        [("highway", "4"), ("name", "a")], [("km", "33")]])
    def test_us5_argument_error_is_400_without_static_data(self, params: Params) -> None:
        """FR-015：不需要地點表就能判定的參數錯誤，靜態資料從未取得時仍回 400。"""
        transport = AgentTdxTransport()
        transport.fail("section", "cms_static", "vd_static")
        with make_agent_client(transport) as c:
            assert c.get(PLACES, params=params).status_code == 400
            assert c.get(PLACES, params=[("name", "新竹")]).status_code == 503

    def test_us5_5_km_without_highway(self, client) -> None:
        """US5-5：只給里程、沒給國道 → HIGHWAY_REQUIRED，candidates 為空物件。"""
        body = places_error(client, [("km", "33")], "HIGHWAY_REQUIRED")
        assert body["details"] == {"candidates": {}}

    @pytest.mark.parametrize("params", [[("name", "關西"), ("km", "33")], [("highway", "3")],
                                        [("highway", "3"), ("name", "關西"), ("km", "33")]])
    def test_us5_5_name_and_km_both_or_neither(self, client, params: Params) -> None:
        """US5-5：名稱與里程同時給或都沒給 → INVALID_ARGUMENT，fields 為 ["name","km"]。"""
        body = places_error(client, params, "INVALID_ARGUMENT")
        assert body["details"] == {"fields": ["name", "km"]}

    def test_us5_6_name_with_highway(self, client) -> None:
        """US5-6：「新竹系統」加國 3 → 只列國 3 的 100.8K。"""
        assert places_ok(client, [("name", "新竹系統"), ("highway", "3")]) == [
            {"highway": "3", "name": "新竹系統", "km": 100.8}]

    def test_us5_7_km_out_of_range(self, client) -> None:
        """US5-7：國 5、60K → KM_OUT_OF_RANGE，details.range 為 [0, 54.3]。"""
        body = places_error(client, [("highway", "5"), ("km", "60")], "KM_OUT_OF_RANGE")
        assert body["details"] == {"km": 60, "range": [0, 54.3]}

    @pytest.mark.parametrize(("params", "details"), [
        ([("highway", "3"), ("km", "33K 500")], {"fields": ["km"]}),  # 未編碼的 +
        ([("highway", "3"), ("km", "汐止")], {"fields": ["km"]}),
        ([("highway", "4"), ("name", "關西")], {"fields": ["highway"], "allowed": ["1", "2", "3", "5"]}),
    ])
    def test_us5_invalid_argument(self, client, params: Params, details: dict) -> None:
        """008 FR-019：data-model §3.2 2b、3a。"""
        assert places_error(client, params, "INVALID_ARGUMENT")["details"] == details


# ---------- US4：分辨資料是否可信 ----------

DATA_TIME = datetime(2026, 12, 12, 0, 43, tzinfo=UTC)  # FIXTURE_DATA_TIME（08:43 台北）
US4_QUERY = [("highway", "1"), ("from", "10"), ("to", "40")]


def us4_transport(**kw) -> AgentTdxTransport:
    t = AgentTdxTransport(**kw)
    t.board("1", "S", 20.0, "南向 25-30K 外線施工")
    return t


def conditions_ok(c: TestClient) -> dict:
    """查 US4_QUERY：斷言 200、no-store、符合 008 契約、data.source 為 TDX 標示（US4-4）。"""
    r = c.get(CONDITIONS, params=US4_QUERY)
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert_agent_conforms(body, "/conditions", 200)
    assert body["data"]["source"] == "交通部運輸資料流通服務平臺（TDX）"
    return body


class TestUS4Trust:
    """US4：資料過舊、沿用舊快取、完全查不到（008 FR-014、FR-016；research R-14）。時鐘以 FakeClock 固定。"""

    def test_us4_1_data_older_than_10_minutes_is_stale(self) -> None:
        """US4-1：資料時間為 11 分鐘前 → 200、stale true、time 為該資料時間。"""
        clock = FakeClock(DATA_TIME + timedelta(minutes=11))
        with make_agent_client(us4_transport(), clock=clock, rate_limit_per_minute=100_000) as c:
            body = conditions_ok(c)
        assert body["data"]["time"] == "2026-12-12T08:43:00+08:00"
        assert body["data"]["stale"] is True
        assert spans(body) == [("work", 25, 30)]

    @pytest.mark.parametrize(("age_sec", "stale"), [(0, False), (599, False), (600, False), (601, True)])
    def test_us4_1_stale_boundary_is_strictly_more_than_600_seconds(self, age_sec: int, stale: bool) -> None:
        """FR-014「超過 10 分鐘」：恰好 600 秒不算過舊，601 秒起為過舊。"""
        clock = FakeClock(DATA_TIME + timedelta(seconds=age_sec))
        with make_agent_client(us4_transport(), clock=clock, rate_limit_per_minute=100_000) as c:
            assert conditions_ok(c)["data"]["stale"] is stale

    @pytest.mark.parametrize("later_sec", [61, 31 * 60])
    def test_us4_2_live_fetch_failed_with_old_cache_is_stale(self, later_sec: int) -> None:
        """US4-2：即時資料取數失敗但有舊快取 → 200、stale true；超過 30 分鐘仍回 200（沿用舊資料不設年限，DEC-11）。
        61 秒時資料時間未滿 10 分鐘，stale 只來自沿用舊快取。"""
        t = us4_transport()
        clock = FakeClock(DATA_TIME)
        with make_agent_client(t, clock=clock, rate_limit_per_minute=100_000) as c:
            assert conditions_ok(c)["data"]["stale"] is False
            t.fail("cms_live")
            clock.advance(later_sec)  # 超過即時資料的快取 TTL（60 秒），需要重新取數
            body = conditions_ok(c)
        assert body["data"] == {"time": "2026-12-12T08:43:00+08:00", "stale": True,
                                "source": "交通部運輸資料流通服務平臺（TDX）"}
        assert spans(body) == [("work", 25, 30)]

    @pytest.mark.parametrize("dataset", ["section", "cms_static", "vd_static"])
    def test_us4_2_static_fetch_failed_with_old_cache_is_stale(self, dataset: str) -> None:
        """靜態資料（交通部看板、路段、VD）取數失敗而沿用舊快取 → stale true；即時資料仍在有效期內、資料時間 31 秒。"""
        t = us4_transport()
        clock = FakeClock(DATA_TIME)
        with make_agent_client(t, clock=clock, rate_limit_per_minute=100_000, static_ttl_sec=30) as c:
            assert conditions_ok(c)["data"]["stale"] is False
            t.fail(dataset)
            clock.advance(31)
            body = conditions_ok(c)
        assert t.calls["cms_live"] == 1  # 即時資料未重取：stale 只來自靜態資料沿用舊快取
        assert body["data"]["stale"] is True

    def test_us4_2_recovered_fetch_is_not_stale(self) -> None:
        """取數恢復後重新取得即時資料 → stale 回到 false。"""
        t = us4_transport()
        clock = FakeClock(DATA_TIME)
        with make_agent_client(t, clock=clock, rate_limit_per_minute=100_000, tdx_retry_backoff_sec=0) as c:
            t.fail("cms_live")
            r = c.get(CONDITIONS, params=US4_QUERY)
            assert r.status_code == 503
            t.recover()
            assert conditions_ok(c)["data"]["stale"] is False

    def test_008_fr014_live_without_data_time_uses_fetch_time_and_is_stale(self) -> None:
        """TDX 沒有提供資料時間 → data.time 為取數時間（+08:00），stale 一律 true（無法確認資料多新）。"""
        clock = FakeClock(datetime(2026, 12, 12, 1, 5, 30, tzinfo=UTC))
        with make_agent_client(us4_transport(data_time=None), clock=clock, rate_limit_per_minute=100_000) as c:
            body = conditions_ok(c)
        assert body["data"]["time"] == "2026-12-12T09:05:30+08:00"
        assert body["data"]["stale"] is True

    @pytest.mark.parametrize("dataset", ["cms_live", "section", "cms_static", "vd_static"])
    def test_us4_3_fetch_failed_without_cache_is_503(self, dataset: str) -> None:
        """US4-3：取數失敗且從未取得 → 503 UPSTREAM_UNAVAILABLE，不回空的 events。"""
        t = us4_transport()
        t.fail(dataset)
        with make_agent_client(t, rate_limit_per_minute=100_000) as c:
            r = c.get(CONDITIONS, params=US4_QUERY)
        assert r.status_code == 503, r.text
        body = r.json()
        assert body["code"] == "UPSTREAM_UNAVAILABLE"
        assert set(body) == {"code", "message", "details"}
        assert "events" not in body and "events" not in json.dumps(body)
        assert_agent_conforms(body, "/conditions", 503)

    def test_us4_4_source_on_every_success(self) -> None:
        """US4-4：任何成功回應（過舊、沿用舊快取、無資料時間皆同）的 data.source 都是 TDX 標示。"""
        for t, clock in ((us4_transport(), FakeClock(DATA_TIME)),
                         (us4_transport(), FakeClock(DATA_TIME + timedelta(hours=2))),
                         (us4_transport(data_time=None), FakeClock(DATA_TIME))):
            with make_agent_client(t, clock=clock, rate_limit_per_minute=100_000) as c:
                conditions_ok(c)

    def test_us4_5_cache_shared_with_web_group(self) -> None:
        """US4-5（FR-016）：快取有效時連續查 conditions 與 web 的 /status，不再向 TDX 取數。"""
        t = us4_transport()
        with make_agent_client(t, clock=FakeClock(DATA_TIME), rate_limit_per_minute=100_000) as c:
            conditions_ok(c)
            assert c.get("/api/v1/highways/1/status").status_code == 200
            first = dict(t.calls)
            assert set(first) == {"cms_static", "section", "vd_static", "cms_live"}
            assert all(n == 1 for n in first.values()), first
            for _ in range(3):
                conditions_ok(c)
                assert c.get("/api/v1/highways/1/status").status_code == 200
        assert dict(t.calls) == first
