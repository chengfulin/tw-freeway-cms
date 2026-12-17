"""008 US4-6、FR-017（research R-9、R-10）：以正式的啟動方式執行服務，全部輸出都不含查詢參數。

讀 repo 根目錄 Dockerfile 最後一個 CMD，以同一個指令在 backend/ 啟動真實的 uvicorn 行程（APP_ENV=test、
TDX_MODE=fixture、隨機埠），送出帶特徵值的 conditions、places 查詢，結束行程後檢查 stdout＋stderr：

- 特徵值的原文與 URL 編碼形式都不出現（uvicorn 存取日誌會印出含查詢字串的網址，須已停用）；
- 確實有這些請求的 JSON request log 行（證明有在記錄，而不是什麼都沒印）；
- uvicorn 的啟動訊息（uvicorn.error）仍保留。

另以 sitecustomize 讓 conditions 拋出未預期例外，確認 500 時 uvicorn 印出的例外日誌與專案的錯誤日誌同樣不含查詢參數。

子行程的環境變數只放白名單（PATH、HOME、語系、暫存目錄）與本測試指定的值，不繼承 TDX 金鑰等其他變數。
特徵值取不常見的小數，避免與 fixture 資料或時間戳碰撞。
以 sh 與 SIGTERM 管理行程，只能在 POSIX 環境（macOS、Linux）執行。
"""

from __future__ import annotations

import contextlib
import json
import os
import signal
import socket
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote, quote_plus

import httpx
import pytest

BACKEND = Path(__file__).resolve().parents[2]
DOCKERFILE = BACKEND.parent / "Dockerfile"
STARTUP_TIMEOUT_SEC = 30.0
SHUTDOWN_TIMEOUT_SEC = 10.0
REQUEST_TIMEOUT_SEC = 10.0
ENV_ALLOWLIST = ("HOME", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TEMP", "TMP", "SYSTEMROOT")

CONDITIONS, PLACES = "/api/agent/v1/conditions", "/api/agent/v1/places"
# (路徑, 參數, conditions 預期狀態碼；places 尚未定案，不斷言狀態碼)
REQUESTS: list[tuple[str, list[tuple[str, str]], int | None]] = [
    (CONDITIONS, [("highway", "1"), ("from", "987.25"), ("to", "987.75")], 400),  # KM_OUT_OF_RANGE
    (CONDITIONS, [("highway", "1"), ("at", "汐止"), ("radiusKm", "4.125")], 200),
    (CONDITIONS, [("highway", "1"), ("at", "汐止"), ("radius", "4.375")], 400),  # 拼錯參數名稱
    (PLACES, [("name", "關西")], None),
    (PLACES, [("highway", "3"), ("km", "33.125")], None),
]
MARKERS = ("987.25", "987.75", "4.125", "4.375", "33.125", "汐止", "關西")


def encoded_forms(value: str) -> set[str]:
    """原文與 URL 編碼形式（大小寫兩種百分比編碼、+ 表示空白的表單編碼）。"""
    forms = {value, quote(value, safe=""), quote_plus(value)}
    return forms | {f.lower() for f in forms if "%" in f}


def dockerfile_cmd() -> list[str]:
    """Dockerfile 最後一個 CMD 的 exec 形式（JSON 陣列）。"""
    cmds = [line.strip()[len("CMD"):].strip() for line in DOCKERFILE.read_text(encoding="utf-8").splitlines()
            if line.strip().startswith("CMD")]
    assert cmds, "Dockerfile 沒有 CMD"
    cmd = json.loads(cmds[-1])
    assert isinstance(cmd, list) and all(isinstance(a, str) for a in cmd), cmds[-1]
    return cmd


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def child_env(port: int, static_dir: Path, extra_pythonpath: Path | None = None) -> dict[str, str]:
    env = {k: os.environ[k] for k in ENV_ALLOWLIST if k in os.environ}
    # 與 Dockerfile 一樣以 PATH 找 uvicorn：本測試所用的虛擬環境優先
    env["PATH"] = os.pathsep.join([str(Path(sys.executable).parent), os.environ.get("PATH", "")])
    env.update({"APP_ENV": "test", "TDX_MODE": "fixture", "PORT": str(port), "STATIC_DIR": str(static_dir),
                "PYTHONUNBUFFERED": "1"})
    if extra_pythonpath is not None:
        env["PYTHONPATH"] = os.pathsep.join([str(extra_pythonpath), str(BACKEND)])
    return env


@contextlib.contextmanager
def running_server(tmp_path: Path, extra_pythonpath: Path | None = None) -> Iterator[tuple[str, Path]]:
    """以 Dockerfile CMD 啟動服務，就緒後 yield（base URL、輸出檔）；結束時一定終止本測試啟動的行程。"""
    port = free_port()
    static_dir = tmp_path / "static"
    static_dir.mkdir()
    log_path = tmp_path / "server.log"
    with log_path.open("wb") as out:
        proc = subprocess.Popen(dockerfile_cmd(), cwd=BACKEND, env=child_env(port, static_dir, extra_pythonpath),
                                stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            base = f"http://127.0.0.1:{port}"
            deadline = time.monotonic() + STARTUP_TIMEOUT_SEC
            while True:
                if proc.poll() is not None:
                    pytest.fail(f"服務提前結束（{proc.returncode}）：\n{log_path.read_text(encoding='utf-8')}")
                with contextlib.suppress(httpx.TransportError):
                    if httpx.get(f"{base}/api/v1/health", timeout=1.0).status_code == 200:
                        break
                if time.monotonic() > deadline:
                    pytest.fail(f"服務 {STARTUP_TIMEOUT_SEC} 秒內未就緒：\n{log_path.read_text(encoding='utf-8')}")
                time.sleep(0.2)
            yield base, log_path
        finally:
            stop(proc)


def stop(proc: subprocess.Popen[bytes]) -> None:
    if proc.poll() is not None:
        return
    proc.send_signal(signal.SIGTERM)
    try:
        proc.wait(timeout=SHUTDOWN_TIMEOUT_SEC)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=SHUTDOWN_TIMEOUT_SEC)


def json_lines(text: str) -> list[dict]:
    out = []
    for line in text.splitlines():
        with contextlib.suppress(ValueError):
            rec = json.loads(line)
            if isinstance(rec, dict):
                out.append(rec)
    return out


def assert_no_markers(output: str) -> None:
    leaks = sorted({form for m in MARKERS for form in encoded_forms(m) if form in output})
    assert not leaks, f"日誌含查詢參數值 {leaks}：\n{output}"
    assert "?" + "highway=" not in output and "radiusKm=" not in output, output


def test_us4_6_dockerfile_cmd_output_has_no_query_values(tmp_path: Path) -> None:
    with running_server(tmp_path) as (base, log_path):
        statuses = []
        with httpx.Client(base_url=base, timeout=REQUEST_TIMEOUT_SEC) as c:
            for path, params, _ in REQUESTS:
                statuses.append(c.get(path, params=params).status_code)
    output = log_path.read_text(encoding="utf-8", errors="replace")

    for (path, _, expected), got in zip(REQUESTS, statuses, strict=True):
        if expected is not None:
            assert got == expected, (path, got, output)
    assert_no_markers(output)

    request_logs = [r for r in json_lines(output) if r.get("event") == "request"]
    paths = [r.get("path") for r in request_logs]
    assert paths.count(CONDITIONS) == 3, request_logs
    assert paths.count(PLACES) == 2, request_logs
    for r in request_logs:
        assert {"method", "path", "status", "duration_ms"} <= set(r), r
    # 網頁伺服器自身的啟動訊息（uvicorn.error）保留
    assert "Application startup complete" in output, output


def test_us4_6_unexpected_error_output_has_no_query_values(tmp_path: Path) -> None:
    """未預期例外（500）時，uvicorn 印出的例外日誌與專案的錯誤日誌都不含網址與查詢參數。"""
    inject = tmp_path / "inject"
    inject.mkdir()
    (inject / "sitecustomize.py").write_text(
        "from app.application import conditions_service\n\n"
        "async def _boom(self, args):\n"
        "    raise RuntimeError('injected failure')\n\n"
        "conditions_service.ConditionsService.conditions = _boom\n",
        encoding="utf-8",
    )
    with running_server(tmp_path, extra_pythonpath=inject) as (base, log_path):
        r = httpx.get(f"{base}{CONDITIONS}", params=REQUESTS[1][1], timeout=REQUEST_TIMEOUT_SEC)
    output = log_path.read_text(encoding="utf-8", errors="replace")

    assert r.status_code == 500, output
    assert "injected failure" in output, output  # 例外確實發生並被記錄
    assert_no_markers(output)
    assert CONDITIONS not in output.replace(f'"path": "{CONDITIONS}"', ""), output  # 只有 request log 記路徑
    recs = json_lines(output)
    assert any(x.get("event") == "unhandled_error" for x in recs), output
    assert any(x.get("event") == "request" and x.get("status") == 500 for x in recs), output
