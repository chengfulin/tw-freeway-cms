"""T119 效能檢查（SC-002、SC-001；research R-9）。

- fixture 模式、共用快取命中時 `/api/v1/highways/{1,2,3,5}/status` 連續 200 次，p95 < 150 ms。
- 回應 gzip 後 < 50 KB（research R-1 契約：每條國道回傳全部事件與看板訊息）。
- `request_log` 每筆請求 log 含 `data_age_sec`（SC-001 以 log 抽查資料延遲）。
- 008 SC-004（research R-18）：同一條件下 agent 群組 `conditions`（20 公里雙向、整條國道）與 `places`（名稱、
  國道＋里程）各連續 200 次，p95 < 1,000 ms。
"""

from __future__ import annotations

import gzip
import io
import json
import logging
import math
import time

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.infrastructure.logging import configure_logging
from app.main import create_app

HIGHWAYS = ("1", "2", "3", "5")
ROUNDS = 200
P95_LIMIT_MS = 150.0
GZIP_LIMIT_BYTES = 50 * 1024


def _client() -> TestClient:
    # 量測 API 本身延遲：放寬速率限制（正式 120/分，429 行為另由契約測試驗）
    settings = Settings(app_env="test", tdx_mode="fixture", rate_limit_per_minute=100_000)
    return TestClient(create_app(settings, prewarm=False, configure_logs=False))


def _p95(samples: list[float]) -> float:
    ordered = sorted(samples)
    return ordered[max(0, math.ceil(len(ordered) * 0.95) - 1)]


@pytest.fixture(scope="module")
def client():
    with _client() as c:
        # 預熱共用快取：之後的請求皆為快取命中
        for h in HIGHWAYS:
            assert c.get(f"/api/v1/highways/{h}/status").status_code == 200
        yield c


@pytest.mark.parametrize("hw", HIGHWAYS)
def test_status_p95_under_150ms_on_cache_hit(client: TestClient, hw: str) -> None:
    samples: list[float] = []
    for _ in range(ROUNDS):
        t0 = time.perf_counter()
        r = client.get(f"/api/v1/highways/{hw}/status")
        samples.append((time.perf_counter() - t0) * 1000)
        assert r.status_code == 200
    p95 = _p95(samples)
    assert p95 < P95_LIMIT_MS, f"國道 {hw} status p95 {p95:.1f} ms ≥ {P95_LIMIT_MS} ms"


@pytest.mark.parametrize("hw", HIGHWAYS)
def test_status_gzip_under_50kb(client: TestClient, hw: str) -> None:
    r = client.get(f"/api/v1/highways/{hw}/status", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200
    body = r.content  # httpx 已解壓；以相同內容重新 gzip 量測傳輸大小
    if len(body) >= 1000:  # GZipMiddleware minimum_size：夠大的回應須實際壓縮（research R-9）
        assert r.headers.get("content-encoding") == "gzip"
    size = len(gzip.compress(body, compresslevel=6))
    assert size < GZIP_LIMIT_BYTES, f"國道 {hw} status gzip 後 {size} bytes ≥ 50 KB"
    assert json.loads(body)["highway"] == hw


def _request_records(c: TestClient, path: str) -> list[dict]:
    stream = io.StringIO()
    handler = configure_logging("INFO", (), stream=stream)
    try:
        assert c.get(path).status_code == 200
    finally:
        logging.getLogger().removeHandler(handler)
    out = []
    for line in stream.getvalue().splitlines():
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if rec.get("event") == "request" or rec.get("fields", {}).get("event") == "request":
            out.append(rec)
    return out


def test_request_log_line_exists_for_status(client: TestClient) -> None:
    recs = _request_records(client, "/api/v1/highways/3/status")
    assert recs, "status 請求沒有 request log"
    flat = json.dumps(recs[-1], ensure_ascii=False)
    assert "/api/v1/highways/3/status" in flat
    assert "duration_ms" in flat


def test_request_log_has_data_age_sec(client: TestClient) -> None:
    recs = _request_records(client, "/api/v1/highways/3/status")
    assert recs
    assert "data_age_sec" in json.dumps(recs[-1])


def test_status_gzip_applied_for_largest_highway(client: TestClient) -> None:
    """R5：無條件斷言至少一條國道（國 1，最大）回應達壓縮門檻且實際 gzip，避免條件式斷言全數略過。"""
    r = client.get("/api/v1/highways/1/status", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200
    assert len(r.content) >= 1000
    assert r.headers.get("content-encoding") == "gzip"


# ---------- 008 SC-004：agent 群組 conditions、places ----------

AGENT_P95_LIMIT_MS = 1000.0
# 20 公里雙向；整條國道（截到國道端點）
AGENT_QUERIES = {
    "20km": {"highway": "1", "from": "10", "to": "30"},
    "whole-1": {"highway": "1", "from": "0", "to": "400"},
    "whole-3": {"highway": "3", "from": "0", "to": "450"},
}


@pytest.mark.parametrize("name", sorted(AGENT_QUERIES), ids=[f"SC-004-{n}" for n in sorted(AGENT_QUERIES)])
def test_008_sc_004_agent_conditions_p95_under_1s_on_cache_hit(client: TestClient, name: str) -> None:
    params = AGENT_QUERIES[name]
    assert client.get("/api/agent/v1/conditions", params=params).status_code == 200  # 預熱分段事件記憶
    samples: list[float] = []
    for _ in range(ROUNDS):
        t0 = time.perf_counter()
        r = client.get("/api/agent/v1/conditions", params=params)
        samples.append((time.perf_counter() - t0) * 1000)
        assert r.status_code == 200
    p95 = _p95(samples)
    print(f"SC-004 conditions {name}: p95 {p95:.1f} ms（{ROUNDS} 次）")
    assert p95 < AGENT_P95_LIMIT_MS, f"conditions {name} p95 {p95:.1f} ms ≥ {AGENT_P95_LIMIT_MS} ms"


# 名稱（含多條國道、去尾「交流道」後為空而列出全部）與國道＋里程
AGENT_PLACES_QUERIES = {
    "name": {"name": "系統"},
    "name-all": {"name": "交流道"},
    "km": {"highway": "1", "km": "50"},
}


@pytest.mark.parametrize("name", sorted(AGENT_PLACES_QUERIES),
                         ids=[f"SC-004-places-{n}" for n in sorted(AGENT_PLACES_QUERIES)])
def test_008_sc_004_agent_places_p95_under_1s_on_cache_hit(client: TestClient, name: str) -> None:
    params = AGENT_PLACES_QUERIES[name]
    first = client.get("/api/agent/v1/places", params=params)
    assert first.status_code == 200, first.text
    assert first.json()["places"], "查詢應有結果，量到的才是實際比對的成本"
    samples: list[float] = []
    for _ in range(ROUNDS):
        t0 = time.perf_counter()
        r = client.get("/api/agent/v1/places", params=params)
        samples.append((time.perf_counter() - t0) * 1000)
        assert r.status_code == 200
    p95 = _p95(samples)
    print(f"SC-004 places {name}: p95 {p95:.1f} ms（{ROUNDS} 次）")
    assert p95 < AGENT_P95_LIMIT_MS, f"places {name} p95 {p95:.1f} ms ≥ {AGENT_P95_LIMIT_MS} ms"
