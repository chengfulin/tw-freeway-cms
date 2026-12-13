"""T001 冒煙腳本 tools/tdx_smoke.py 的離線測試（respx 替身，不連真實 TDX）。"""
import importlib.util
import json
import sys
from pathlib import Path

import httpx
import pytest
import respx

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / "tests" / "fixtures" / "tdx_samples"  # T001 真實樣本（去除 `_` 中繼鍵後當作替身回應）


def _load():
    spec = importlib.util.spec_from_file_location("tdx_smoke", ROOT / "tools" / "tdx_smoke.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["tdx_smoke"] = mod  # dataclass 需要模組已註冊
    spec.loader.exec_module(mod)
    return mod


smoke = _load()


def test_missing_credentials_exits_with_clear_error(monkeypatch, capsys):
    monkeypatch.delenv("TDX_CLIENT_ID", raising=False)
    monkeypatch.delenv("TDX_CLIENT_SECRET", raising=False)
    assert smoke.main(["--no-write"]) == 2
    err = capsys.readouterr().err
    assert "TDX_CLIENT_ID" in err and "TDX_CLIENT_SECRET" in err


def test_assert_no_secrets_blocks_leak():
    with pytest.raises(smoke.SmokeError):
        smoke.assert_no_secrets('{"x": "abc-secret-xyz"}', ["", "secret"])
    smoke.assert_no_secrets('{"x": 1}', ["", "secret"])


@respx.mock
def test_run_against_fake_tdx_writes_samples_without_secrets(monkeypatch, tmp_path):
    cid, secret, token = "fake-client-id-123", "fake-secret-456", "fake-token-789"
    for var in ("TDX_BASE_URL", "TDX_AUTH_URL", "TDX_HTTP_TIMEOUT_SEC"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("TDX_CLIENT_ID", cid)
    monkeypatch.setenv("TDX_CLIENT_SECRET", secret)
    monkeypatch.setattr(smoke, "SAMPLES_DIR", tmp_path / "a" / "b" / "tdx_samples")
    respx.post(smoke.DEFAULT_AUTH_URL).mock(return_value=httpx.Response(200, json={"access_token": token}))
    for name, path in smoke.DATASETS.items():
        body = json.loads((SAMPLES / f"{name}.json").read_text())
        body = {k: v for k, v in body.items() if not k.startswith("_")}
        respx.get(smoke.DEFAULT_BASE_URL + path).mock(return_value=httpx.Response(200, json=body))

    assert smoke.main([]) == 0
    out = smoke.SAMPLES_DIR
    for name in smoke.DATASETS:
        text = (out / f"{name}.json").read_text()
        assert cid not in text and secret not in text and token not in text
    live = json.loads((out / "cms_live.json").read_text())["CMSLives"]
    assert live and all(r["Messages"] for r in live)
    readme = (out / "README.md").read_text()
    assert "根層 `UpdateTime`" in readme


def test_wrap_sample_is_always_an_object_parsable_by_adapter():
    """R4：根為陣列或物件的回應，樣本都是物件、`_sample` 中繼資料在根層，adapter 取得同一批紀錄。"""
    from app.infrastructure.tdx_adapters import records

    recs = [{"CMSID": "A", "RoadID": "000010"}, {"CMSID": "B", "RoadID": "000030"}]
    as_list = smoke.wrap_sample("cms_static", recs, recs, None)
    assert isinstance(as_list, dict) and as_list["records"] == recs
    assert as_list["_sample"]["dataset"] == "cms_static"
    assert records(as_list, "cms_static") == recs

    body = {"UpdateTime": "2026-12-12T22:00:00+08:00", "CMSs": recs + [{"CMSID": "C"}]}
    as_dict = smoke.wrap_sample("cms_static", body, recs, "CMSs")
    assert as_dict["UpdateTime"] == body["UpdateTime"] and as_dict["CMSs"] == recs
    assert "body" not in as_dict and "records" not in as_dict
    assert records(as_dict, "cms_static") == recs
