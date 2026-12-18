"""008 T007：agent 群組契約（specs/008-conditions-api/contracts/openapi.yaml）的測試輔助（FR-018、R-13）。

以既有契約測試同一套 openapi-schema-validator＋pyyaml 載入 008 契約，提供：
- assert_agent_conforms(body, path, status)：回應 body 符合契約某路徑、某狀態碼的 schema（含 components.responses 的
  $ref，如 429、503）。
- assert_agent_error(body)：符合契約 components.schemas.Error（404、405 等共用 handler 的回應）。
- contract_paths()、contract_params(path)：契約的路徑集合與某路徑 GET 的參數名稱集合。
web 群組（002 契約）的對應輔助在 test_openapi_contract.py，兩者互不引用。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml
from openapi_schema_validator import OAS31Validator, oas31_format_checker
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

REPO = Path(__file__).resolve().parents[3]
AGENT_SPEC_PATH = REPO / "specs" / "008-conditions-api" / "contracts" / "openapi.yaml"
AGENT_SPEC: dict[str, Any] = yaml.safe_load(AGENT_SPEC_PATH.read_text(encoding="utf-8"))
AGENT_PREFIX = "/api/agent/v1"
_URN = "urn:agent-spec"
_REGISTRY = Registry().with_resource(_URN, Resource.from_contents(AGENT_SPEC, default_specification=DRAFT202012))


def _validator(schema: dict[str, Any]) -> OAS31Validator:
    return OAS31Validator(schema, registry=_REGISTRY, format_checker=oas31_format_checker)


def response_schema(path: str, status: int) -> dict[str, Any]:
    """契約中 GET <path> 的 <status> 回應 JSON schema（解開 components.responses 的 $ref）。"""
    resp = AGENT_SPEC["paths"][path]["get"]["responses"][str(status)]
    if "$ref" in resp:
        resp = AGENT_SPEC["components"]["responses"][resp["$ref"].rsplit("/", 1)[-1]]
    schema = resp["content"]["application/json"]["schema"]
    if "$ref" in schema:
        return {"$ref": _URN + schema["$ref"]}
    return schema


def assert_agent_conforms(body: Any, path: str, status: int) -> None:
    """body 符合 008 契約 GET <path>（如 "/conditions"）<status> 回應的 schema；不符時拋 ValidationError。"""
    _validator(response_schema(path, status)).validate(body)


def assert_agent_error(body: Any) -> None:
    """body 符合 008 契約的 Error（{code, message, details}）。"""
    _validator({"$ref": _URN + "#/components/schemas/Error"}).validate(body)


def contract_paths() -> set[str]:
    """契約路徑（不含 servers 前綴），如 {"/conditions", "/places"}。"""
    return set(AGENT_SPEC["paths"])


def contract_params(path: str) -> set[str]:
    """契約中 GET <path> 的參數名稱集合。"""
    return {p["name"] for p in AGENT_SPEC["paths"][path]["get"].get("parameters", [])}


def response_examples(path: str, status: int) -> dict[str, Any]:
    """契約中 GET <path> 的 <status> 回應範例（examples 的 value；單一 example 以 "example" 為鍵）。"""
    content = AGENT_SPEC["paths"][path]["get"]["responses"][str(status)]["content"]["application/json"]
    if "examples" in content:
        return {k: v["value"] for k, v in content["examples"].items()}
    return {"example": content["example"]} if "example" in content else {}
