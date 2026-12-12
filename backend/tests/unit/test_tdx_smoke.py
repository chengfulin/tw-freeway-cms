"""T001 冒煙腳本 tools/tdx_smoke.py 的離線測試（respx 替身，不連真實 TDX）。"""
import importlib.util
import json
import sys
from pathlib import Path

import httpx
import pytest
import respx

ROOT = Path(__file__).resolve().parents[2]
PROVISIONAL = ROOT / "tests" / "fixtures" / "tdx_samples" / "provisional"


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
        body = json.loads((PROVISIONAL / f"{name}.json").read_text())
        body = {k: v for k, v in body.items() if not k.startswith("_")}
        respx.get(smoke.DEFAULT_BASE_URL + path).mock(return_value=httpx.Response(200, json=body))

    assert smoke.main([]) == 0
    out = smoke.SAMPLES_DIR
    for name in smoke.DATASETS:
        text = (out / f"{name}.json").read_text()
        assert cid not in text and secret not in text and token not in text
    live = json.loads((out / "cms_live.json").read_text())["body"]["CMSLives"]
    assert live and all(r["Messages"] for r in live)
    readme = (out / "README.md").read_text()
    assert "根層 `UpdateTime`" in readme
