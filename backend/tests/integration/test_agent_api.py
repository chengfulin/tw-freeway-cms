"""008：agent 群組 /api/agent/v1 整合測試（US1～US5、SC-003）。

經 TestClient＋tests/integration/agent_support.py 組出即時資料與 FakeClock。驗收情境的測試名稱含情境編號
（us3_7…），其餘以 008 FR-nnn 標示。本檔先有「通用檢查」（T009）；各 story 的類別由後續任務加入。
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from tests.contract.agent_contract import assert_agent_conforms
from tests.integration.agent_support import make_agent_client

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
