"""008 T007：agent 群組（/api/agent/v1）符合 specs/008-conditions-api/contracts/openapi.yaml（FR-017、FR-018、R-13）。

本檔涵蓋：端點集合、逐端點參數名稱、無座標與 request body、無 X-Fixture-Scenario、未知路徑 404 與非 GET 405
的錯誤格式（R-20）；conditions 與 places 的 200、400 範例情境（FR-015、FR-019）；conditions 的 data 欄位、
429（Retry-After）與 503（無快取）（FR-014、FR-016）。
web 群組（002 契約）的對應檢查在 test_openapi_contract.py。
"""

from __future__ import annotations

import re
from typing import Any

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.contract.agent_contract import (
    AGENT_PREFIX,
    AGENT_SPEC,
    AGENT_SPEC_PATH,
    assert_agent_conforms,
    assert_agent_error,
    contract_params,
    contract_paths,
    response_examples,
)

COORD = re.compile(r"lat|lon|lng|coord|position|gps|geo", re.I)


@pytest.fixture(scope="module")
def client():
    app = create_app(Settings(app_env="test", tdx_mode="fixture"), prewarm=False, configure_logs=False)
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def dev_openapi() -> dict[str, Any]:
    app = create_app(Settings(app_env="development", tdx_mode="fixture"), prewarm=False, configure_logs=False)
    return app.openapi()


def agent_paths(openapi: dict[str, Any]) -> dict[str, Any]:
    """開發模式 OpenAPI 中屬 agent 群組的路徑（去前綴）→ 操作。"""
    return {p.removeprefix(AGENT_PREFIX): ops for p, ops in openapi["paths"].items()
            if p.startswith(AGENT_PREFIX + "/")}


# ---------- 契約檔本身 ----------

CONTRACT_EXAMPLES = [(path, status, name, body) for path in sorted(contract_paths()) for status in (200, 400)
                     for name, body in response_examples(path, status).items()]


def test_008_contract_has_200_and_400_examples() -> None:
    """008 FR-018：契約的兩個端點都有 200 與 400 範例。"""
    assert {(p, s) for p, s, _, _ in CONTRACT_EXAMPLES} == {(p, s) for p in contract_paths() for s in (200, 400)}


@pytest.mark.parametrize(("path", "status", "name", "body"), CONTRACT_EXAMPLES,
                         ids=[f"{p}-{s}-{n}" for p, s, n, _ in CONTRACT_EXAMPLES])
def test_008_contract_examples_conform_to_own_schemas(path: str, status: int, name: str, body: Any) -> None:
    """008 FR-018：輔助函式自我檢查，契約內的 200／400 範例都符合契約 schema。"""
    assert_agent_conforms(body, path, status)


# ---------- 端點集合與參數（FR-018）----------

def test_008_fr018_agent_router_routes_match_contract_paths() -> None:
    from app.transport.agent.routers import agent_api

    routes = {r.path.removeprefix(AGENT_PREFIX) for r in agent_api.routes
              if isinstance(r, APIRoute) and r.include_in_schema}
    assert routes == contract_paths()
    assert all(r.methods == {"GET"} for r in agent_api.routes if isinstance(r, APIRoute))


def test_008_fr018_openapi_agent_paths_match_contract(dev_openapi) -> None:
    paths = agent_paths(dev_openapi)
    assert set(paths) == contract_paths()
    for path, ops in paths.items():
        assert set(ops) == {"get"}, path


@pytest.mark.parametrize("path", sorted(contract_paths()))
def test_008_fr018_openapi_params_match_contract(dev_openapi, path: str) -> None:
    """逐端點參數名稱＝契約（含別名 radiusKm、from）；operationId 同契約。"""
    op = agent_paths(dev_openapi).get(path, {}).get("get")
    assert op is not None, f"開發模式 OpenAPI 缺 {AGENT_PREFIX}{path}"
    assert {p["name"] for p in op.get("parameters", [])} == contract_params(path)
    assert all(p["in"] == "query" for p in op.get("parameters", []))
    assert op.get("operationId") == AGENT_SPEC["paths"][path]["get"]["operationId"]


def test_008_fr017_no_coordinate_parameters_or_body(dev_openapi) -> None:
    """FR-017：agent 群組不接收座標、沒有 request body（契約與實作皆然）。"""
    for spec in (AGENT_SPEC, {"paths": agent_paths(dev_openapi)}):
        for path, ops in spec["paths"].items():
            for op in ops.values():
                for p in op.get("parameters", []):
                    assert not COORD.search(p["name"]), (path, p["name"])
                assert "requestBody" not in op, path


def test_008_r19_fixture_scenario_header_not_in_agent_contract_or_openapi(dev_openapi) -> None:
    assert "x-fixture-scenario" not in AGENT_SPEC_PATH.read_text(encoding="utf-8").lower()
    assert "x-fixture-scenario" not in str(agent_paths(dev_openapi)).lower()


# ---------- 200 回應（FR-011、FR-013）----------

def test_008_fr011_conditions_200_conforms_with_all_fields() -> None:
    """conditions 200：events（含 level、near、boards、6 則原文截為 5）與 messages（placeKm、aboutRoad 有值與 null）
    逐欄符合 008 契約，且無契約外的欄位。"""
    from tests.agent_places import AGENT_PLACES
    from tests.integration.agent_support import AgentTdxTransport, make_agent_client

    t = AgentTdxTransport(places={**AGENT_PLACES, "3": {**AGENT_PLACES["3"], "土城": 34.0}})
    for i, text in enumerate(["南向 30-40K 施工", "南向 31-39K 施工", "南向 32-38K 施工", "南向 33-37K 施工",
                              "南向 34-36K 施工", "南向 35-35.5K 施工"]):
        t.board("3", "S", 29.0 + i / 10, text)
    t.board("3", "S", 30.0, "土城入口封閉")
    t.board("3", None, 34.0, "台61西濱快速道路 施工封閉")
    with make_agent_client(t, rate_limit_per_minute=100_000) as c:
        r = c.get(AGENT_PREFIX + "/conditions", params={"highway": "3", "from": "30", "to": "40"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert_agent_conforms(body, "/conditions", 200)
    (event,) = body["events"]
    assert len(event["texts"]) == 5
    schemas = AGENT_SPEC["components"]["schemas"]
    assert set(event) == set(schemas["ConditionEvent"]["properties"])
    assert len(body["messages"]) == 2
    for m in body["messages"]:
        assert set(m) == set(schemas["ConditionMessage"]["properties"])
    assert {(m["placeKm"], m["aboutRoad"]) for m in body["messages"]} == {(34, None), (None, "台61")}
    assert set(body["query"]) == set(schemas["ConditionsResponse"]["properties"]["query"]["properties"])
    assert set(body["data"]) == set(schemas["ConditionsResponse"]["properties"]["data"]["properties"])


# ---------- 400 範例情境（FR-015）----------

# 契約 conditions 400 範例名稱 → 產生該錯誤的查詢（地點表為 tests/agent_places.py）
CONDITIONS_400_SCENARIOS: dict[str, list[tuple[str, str]]] = {
    "highwayRequired": [("at", "新竹系統")],
    "placeAmbiguous": [("highway", "1"), ("at", "中壢轉接")],
    "placeNotFound": [("highway", "1"), ("at", "大溪")],
    "placesOnDifferentHighways": [("from", "坪林"), ("to", "林口")],
    "kmOutOfRange": [("highway", "5"), ("from", "60"), ("to", "70")],
    "invalidDirection": [("highway", "2"), ("from", "0"), ("to", "10"), ("direction", "N")],
    "missingEnd": [("highway", "1"), ("from", "10")],
    "unknownParameter": [("highway", "1"), ("at", "台中"), ("radius", "5")],
}


def test_us3_fr015_every_conditions_400_example_has_scenario() -> None:
    assert set(CONDITIONS_400_SCENARIOS) == set(response_examples("/conditions", 400))


@pytest.mark.parametrize("name", sorted(CONDITIONS_400_SCENARIOS))
def test_us3_fr015_conditions_400_matches_contract_example(name: str) -> None:
    """契約每個 conditions 400 範例：實際回應的 code 與 details 等於範例，且符合契約 ArgumentError。"""
    from tests.integration.agent_support import make_agent_client

    with make_agent_client(rate_limit_per_minute=100_000) as c:
        r = c.get(AGENT_PREFIX + "/conditions", params=CONDITIONS_400_SCENARIOS[name])
    assert r.status_code == 400, r.text
    body = r.json()
    example = response_examples("/conditions", 400)[name]
    assert (body["code"], body["details"]) == (example["code"], example["details"])
    assert set(body) == {"code", "message", "details"} and body["message"]
    assert_agent_conforms(body, "/conditions", 400)
    assert_agent_error(body)


# ---------- places 200 與 400 範例情境（FR-019、FR-015）----------

# 契約 places 範例名稱 → 產生該回應的查詢（地點表為 tests/agent_places.py）
PLACES_200_SCENARIOS: dict[str, list[tuple[str, str]]] = {
    "byName": [("name", "新竹系統")],  # US5-1
    "byKm": [("highway", "3"), ("km", "33")],  # US5-3
}
PLACES_400_SCENARIOS: dict[str, list[tuple[str, str]]] = {
    "highwayRequired": [("km", "33")],  # US5-5
    "invalidCombination": [("name", "關西"), ("km", "33")],
    "kmOutOfRange": [("highway", "5"), ("km", "60")],  # US5-7
}


def test_us5_every_places_example_has_scenario() -> None:
    """008 FR-019：契約的每個 places 範例都有對應的查詢情境。"""
    assert set(PLACES_200_SCENARIOS) == set(response_examples("/places", 200))
    assert set(PLACES_400_SCENARIOS) == set(response_examples("/places", 400))


@pytest.mark.parametrize("name", sorted(PLACES_200_SCENARIOS))
def test_us5_fr019_places_200_matches_contract_example(name: str) -> None:
    """契約每個 places 200 範例：實際回應等於範例（places 與頂層 source），且無契約外的欄位。"""
    from tests.integration.agent_support import make_agent_client

    with make_agent_client(rate_limit_per_minute=100_000) as c:
        r = c.get(AGENT_PREFIX + "/places", params=PLACES_200_SCENARIOS[name])
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert body == response_examples("/places", 200)[name]
    assert_agent_conforms(body, "/places", 200)
    schemas = AGENT_SPEC["components"]["schemas"]
    assert set(body) == set(schemas["PlacesResponse"]["properties"])
    assert all(set(p) == set(schemas["Place"]["properties"]) for p in body["places"])


@pytest.mark.parametrize("name", sorted(PLACES_400_SCENARIOS))
def test_us5_fr015_places_400_matches_contract_example(name: str) -> None:
    """契約每個 places 400 範例：實際回應的 code 與 details 等於範例，且符合契約 ArgumentError。"""
    from tests.integration.agent_support import make_agent_client

    with make_agent_client(rate_limit_per_minute=100_000) as c:
        r = c.get(AGENT_PREFIX + "/places", params=PLACES_400_SCENARIOS[name])
    assert r.status_code == 400, r.text
    body = r.json()
    example = response_examples("/places", 400)[name]
    assert (body["code"], body["details"]) == (example["code"], example["details"])
    assert set(body) == {"code", "message", "details"} and body["message"]
    assert_agent_conforms(body, "/places", 400)
    assert_agent_error(body)


# ---------- 未知路徑與方法（R-20）----------

def test_008_r20_unknown_agent_path_404_conforms(client) -> None:
    r = client.get(AGENT_PREFIX + "/nope")
    assert r.status_code == 404
    assert r.json()["code"] == "NOT_FOUND"
    assert set(r.json()) == {"code", "message", "details"}
    assert_agent_error(r.json())


def test_008_r20_post_conditions_405_conforms(client) -> None:
    """008 FR-015：非 GET 方法回 405，格式符合 agent 契約的 Error。"""
    r = client.post(AGENT_PREFIX + "/conditions")
    assert r.status_code == 405
    assert r.json()["code"] == "INVALID_ARGUMENT"
    assert set(r.json()) == {"code", "message", "details"}
    assert_agent_error(r.json())


# ---------- data、429、503（FR-014、FR-016）----------

def test_us4_conditions_data_fields_conform() -> None:
    """data 恰為 time、stale、source；time 為 +08:00 的 ISO 8601、stale 為布林、source 為 TDX 標示。"""
    from datetime import UTC, datetime, timedelta

    from app.infrastructure.clock import FakeClock
    from tests.integration.agent_support import AgentTdxTransport, make_agent_client

    schema = AGENT_SPEC["components"]["schemas"]["ConditionsResponse"]["properties"]["data"]
    for clock, stale in ((FakeClock(), False), (FakeClock(datetime(2026, 12, 12, 0, 43, tzinfo=UTC)
                                                           + timedelta(minutes=11)), True)):
        with make_agent_client(AgentTdxTransport(), clock=clock, rate_limit_per_minute=100_000) as c:
            r = c.get(AGENT_PREFIX + "/conditions", params={"highway": "1", "from": "10", "to": "20"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert_agent_conforms(body, "/conditions", 200)
        data = body["data"]
        assert set(data) == set(schema["properties"]) == set(schema["required"]) == {"time", "stale", "source"}
        assert datetime.fromisoformat(data["time"]).utcoffset() == timedelta(hours=8)
        assert data["stale"] is stale
        assert data["source"] == "交通部運輸資料流通服務平臺（TDX）"


def test_us4_conditions_429_conforms_with_retry_after() -> None:
    from tests.integration.agent_support import make_agent_client

    with make_agent_client(rate_limit_per_minute=1) as c:
        c.get(AGENT_PREFIX + "/conditions", params={"highway": "1", "from": "10", "to": "20"})
        r = c.get(AGENT_PREFIX + "/conditions", params={"highway": "1", "from": "10", "to": "20"})
    assert r.status_code == 429
    assert r.json()["code"] == "RATE_LIMITED"
    assert set(r.json()) == {"code", "message", "details"}
    assert "Retry-After" in AGENT_SPEC["components"]["responses"]["RateLimited"]["headers"]
    assert int(r.headers["retry-after"]) >= 1
    assert_agent_conforms(r.json(), "/conditions", 429)


def test_us4_conditions_503_without_cache_conforms() -> None:
    from tests.integration.agent_support import AgentTdxTransport, make_agent_client

    t = AgentTdxTransport()
    t.fail("cms_live")
    with make_agent_client(t, rate_limit_per_minute=100_000) as c:
        r = c.get(AGENT_PREFIX + "/conditions", params={"highway": "1", "from": "10", "to": "20"})
    assert r.status_code == 503
    assert r.json()["code"] == "UPSTREAM_UNAVAILABLE"
    assert set(r.json()) == {"code", "message", "details"}
    assert_agent_conforms(r.json(), "/conditions", 503)
