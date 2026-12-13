"""T037：已提交的前端 API 快照（frontend/tests/fixtures/api-snapshots/）須與目前後端輸出一致。

不一致時重新產生：`uv run python tools/snapshot_api_fixtures.py` 並提交。
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

TOOL = Path(__file__).resolve().parents[2] / "tools" / "snapshot_api_fixtures.py"


def test_committed_api_snapshots_are_current(capsys) -> None:
    spec = importlib.util.spec_from_file_location("snapshot_api_fixtures", TOOL)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    rc = mod.main(["--check"])
    assert rc == 0, capsys.readouterr().out
