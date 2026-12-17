"""T033：四端點回應符合 specs/002-requirement-refinement/contracts/openapi.yaml（camelCase、統一錯誤格式）。

001 契約凍結於 0.1.0；002 起以 002 契約為準（001 契約＋Event.id 規則、Event.segments）。
008 起 API 分兩群（FR-018、R-13）：本檔只對照 web 群組（/api/v1），路徑與參數的斷言先取 /api/v1/ 開頭者、內容不變；
agent 群組（/api/agent/v1）見 test_agent_openapi_contract.py。座標與 request body 的禁止擴及 008 契約與全部路徑。
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from openapi_schema_validator import OAS31Validator, oas31_format_checker
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

from app.config import Settings
from app.infrastructure.tdx_client import TdxError
from app.main import create_app
from app.transport.routers import api

REPO = Path(__file__).resolve().parents[3]
SPEC_PATH = REPO / "specs" / "002-requirement-refinement" / "contracts" / "openapi.yaml"
SPEC: dict[str, Any] = yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))
AGENT_SPEC_PATH = REPO / "specs" / "008-conditions-api" / "contracts" / "openapi.yaml"
AGENT_SPEC: dict[str, Any] = yaml.safe_load(AGENT_SPEC_PATH.read_text(encoding="utf-8"))
REGISTRY = Registry().with_resource("urn:spec", Resource.from_contents(SPEC, default_specification=DRAFT202012))
PREFIX = "/api/v1"
AGENT_PREFIX = "/api/agent/v1"


def response_schema(path: str, status: int) -> dict[str, Any]:
    resp = SPEC["paths"][path]["get"]["responses"][str(status)]
    if "$ref" in resp:
        resp = SPEC["components"]["responses"][resp["$ref"].rsplit("/", 1)[-1]]
    schema = resp["content"]["application/json"]["schema"]
    if "$ref" in schema:
        return {"$ref": "urn:spec" + schema["$ref"]}
    return schema


def assert_conforms(body: Any, path: str, status: int) -> None:
    OAS31Validator(response_schema(path, status), registry=REGISTRY, format_checker=oas31_format_checker).validate(body)


def snake_keys(obj: Any) -> list[str]:
    if isinstance(obj, dict):
        return [k for k in obj if "_" in k] + [s for v in obj.values() for s in snake_keys(v)]
    if isinstance(obj, list):
        return [s for v in obj for s in snake_keys(v)]
    return []


@pytest.fixture(scope="module")
def client():
    app = create_app(Settings(app_env="test", tdx_mode="fixture"), prewarm=False, configure_logs=False)
    with TestClient(app) as c:
        yield c


class DownTransport:
    scenarios: tuple[str, ...] = ()

    async def fetch(self, dataset: str, scenario: str | None = None):
        raise TdxError(dataset, 503, "http")

    async def aclose(self) -> None:
        return None


# ---------- 200 ----------

def test_highways_conforms(client) -> None:
    r = client.get(PREFIX + "/highways")
    assert r.status_code == 200
    body = r.json()
    assert_conforms(body, "/highways", 200)
    assert [h["id"] for h in body["highways"]] == ["1", "2", "3", "5"]
    assert not snake_keys(body)
    h2 = next(h for h in body["highways"] if h["id"] == "2")
    assert (h2["directions"], h2["incDirection"]) == (["E", "W"], "E")
    for h in body["highways"]:
        kms = [ic["km"] for ic in h["interchanges"]]
        assert kms == sorted(kms)
        assert (h["minKm"], h["maxKm"]) == (min(kms), max(kms))
        assert bool(h["elevatedRanges"]) is (h["id"] == "1")


@pytest.mark.parametrize("highway", ["1", "2", "3", "5"])
def test_status_conforms(client, highway: str) -> None:
    r = client.get(f"{PREFIX}/highways/{highway}/status")
    assert r.status_code == 200
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert_conforms(body, "/highways/{highway}/status", 200)
    assert body["highway"] == highway
    assert re.search(r"\+08:00$", body["dataTime"])
    assert not snake_keys(body)
    assert all(e["highway"] == highway for e in body["events"])


def test_geometry_conforms_with_etag(client) -> None:
    r = client.get(PREFIX + "/geometry")
    assert r.status_code == 200
    assert_conforms(r.json(), "/geometry", 200)
    assert not snake_keys(r.json())
    etag = r.headers["etag"]
    assert "max-age=3600" in r.headers["cache-control"]
    r2 = client.get(PREFIX + "/geometry", headers={"If-None-Match": etag})
    assert r2.status_code == 304
    assert r2.content == b""
    assert r2.headers["etag"] == etag


def test_health_conforms(client) -> None:
    r = client.get(PREFIX + "/health")
    assert r.status_code == 200
    OAS31Validator(SPEC["paths"]["/health"]["get"]["responses"]["200"]["content"]["application/json"]["schema"],
                   registry=REGISTRY).validate(r.json())
    assert r.json()["status"] == "ok"


# ---------- 錯誤 ----------

@pytest.mark.parametrize("bad", ["4", "0", "01", "abc", "1A"])
def test_invalid_highway_400(client, bad: str) -> None:
    r = client.get(f"{PREFIX}/highways/{bad}/status")
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_ARGUMENT"
    assert_conforms(r.json(), "/highways/{highway}/status", 400)
    assert set(r.json()) == {"code", "message", "details"}


@pytest.mark.parametrize("path,spec_path", [
    ("/highways/1/status", "/highways/{highway}/status"), ("/highways", "/highways"), ("/geometry", "/geometry"),
])
def test_upstream_unavailable_503_without_cache(path: str, spec_path: str) -> None:
    app = create_app(Settings(app_env="test", tdx_mode="fixture"), transport=DownTransport(), prewarm=False,
                     configure_logs=False)
    with TestClient(app) as c:
        r = c.get(PREFIX + path)
    assert r.status_code == 503
    assert r.json()["code"] == "UPSTREAM_UNAVAILABLE"
    assert_conforms(r.json(), spec_path, 503)


def test_unknown_api_path_404_error_format(client) -> None:
    r = client.get(PREFIX + "/nope")
    assert r.status_code == 404
    assert r.json()["code"] == "NOT_FOUND"
    OAS31Validator({"$ref": "urn:spec#/components/schemas/Error"}, registry=REGISTRY).validate(r.json())


# ---------- 端點集合與參數 ----------

def dev_openapi() -> dict[str, Any]:
    app = create_app(Settings(app_env="development", tdx_mode="fixture"), prewarm=False, configure_logs=False)
    return app.openapi()


def web_paths(openapi: dict[str, Any]) -> dict[str, Any]:
    """開發模式 OpenAPI 中屬 web 群組（/api/v1/）的路徑 → 操作（008 R-13）。"""
    return {p: ops for p, ops in openapi["paths"].items() if p.startswith(PREFIX + "/")}


def test_routes_match_contract_paths() -> None:
    routes = {r.path.removeprefix(PREFIX) for r in api.routes if isinstance(r, APIRoute) and r.include_in_schema}
    assert routes == set(SPEC["paths"])
    assert {p.removeprefix(PREFIX) for p in web_paths(dev_openapi())} == set(SPEC["paths"])


def test_008_fr018_every_api_path_belongs_to_exactly_one_group() -> None:
    """008 FR-018：每個 /api/ 路徑恰屬 web（/api/v1/）或 agent（/api/agent/v1/）之一，不出現第三群。"""
    for path in dev_openapi()["paths"]:
        groups = [g for g in (PREFIX + "/", AGENT_PREFIX + "/") if path.startswith(g)]
        assert len(groups) == 1, path


def test_no_coordinate_parameters_anywhere() -> None:
    """FR-007、R-5：API 不接收任何座標（008 FR-017：兩群皆然，含 008 契約）。"""
    coord = re.compile(r"lat|lon|lng|coord|position|gps|geo", re.I)
    for spec in (SPEC, AGENT_SPEC, dev_openapi()):
        for path, ops in spec["paths"].items():
            for op in ops.values():
                for p in op.get("parameters", []):
                    assert not coord.search(p["name"]), (path, p["name"])
                assert "requestBody" not in op, path
    gen = web_paths(dev_openapi())
    params = {p["name"] for ops in gen.values() for op in ops.values() for p in op.get("parameters", [])}
    assert params == {"highway"}


def test_fixture_scenario_header_not_in_contracts() -> None:
    assert "x-fixture-scenario" not in SPEC_PATH.read_text(encoding="utf-8").lower()
    assert "x-fixture-scenario" not in AGENT_SPEC_PATH.read_text(encoding="utf-8").lower()
    assert "x-fixture-scenario" not in str(dev_openapi()).lower()
