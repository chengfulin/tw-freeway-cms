"""008 T007：agent 群組（/api/agent/v1）符合 specs/008-conditions-api/contracts/openapi.yaml（FR-017、FR-018、R-13）。

本檔是骨架：端點集合、逐端點參數名稱、無座標與 request body、無 X-Fixture-Scenario、未知路徑 404 與非 GET 405
的錯誤格式（R-20）。各回應（200、400 範例情境、429、503）由 US1、US3～US5 的任務補進來。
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
    assert {(p, s) for p, s, _, _ in CONTRACT_EXAMPLES} == {(p, s) for p in contract_paths() for s in (200, 400)}


@pytest.mark.parametrize(("path", "status", "name", "body"), CONTRACT_EXAMPLES,
                         ids=[f"{p}-{s}-{n}" for p, s, n, _ in CONTRACT_EXAMPLES])
def test_008_contract_examples_conform_to_own_schemas(path: str, status: int, name: str, body: Any) -> None:
    """輔助函式自我檢查：契約內的 200／400 範例都符合契約 schema。"""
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


# ---------- 未知路徑與方法（R-20）----------

def test_008_r20_unknown_agent_path_404_conforms(client) -> None:
    r = client.get(AGENT_PREFIX + "/nope")
    assert r.status_code == 404
    assert r.json()["code"] == "NOT_FOUND"
    assert set(r.json()) == {"code", "message", "details"}
    assert_agent_error(r.json())


def test_008_r20_post_conditions_405_conforms(client) -> None:
    r = client.post(AGENT_PREFIX + "/conditions")
    assert r.status_code == 405
    assert r.json()["code"] == "INVALID_ARGUMENT"
    assert set(r.json()) == {"code", "message", "details"}
    assert_agent_error(r.json())
