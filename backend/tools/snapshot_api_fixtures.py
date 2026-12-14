"""前端 API 快照工具（T037；research R-6、R-11）。

以 APP_ENV=test TDX_MODE=fixture 建立 app（TestClient，時鐘固定在 fixture 資料時間），把各情境
（X-Fixture-Scenario）下的 /api/v1/highways、/api/v1/highways/{1,2,3,5}/status、/api/v1/geometry 回應寫入
frontend/tests/fixtures/api-snapshots/：

- highways.json、geometry.json：與情境無關，各一份。
- status-{h}.json：未帶情境；status-{h}-scn{X}.json：情境 X（SCN 全部情境，v7：A／B／C／D／H／I／J／K）。
- status-3-late.json：含 Prototype「新出現」事件 N1（EV late）的國 3 回應，供 Vitest 製造新增事件。
- manifest.json：檔案清單與來源說明。

快照只供 Vitest 單元／元件測試（FakeApi）使用，E2E 不使用；資料狀態變化由各測試在記憶體內改寫快照產生。

用法（backend/ 目錄）：
    uv run python tools/snapshot_api_fixtures.py          # 重新產生
    uv run python tools/snapshot_api_fixtures.py --check  # 只比對，不一致時結束碼 1
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import REPO_ROOT, Settings  # noqa: E402
from app.domain.models import HIGHWAYS  # noqa: E402
from app.infrastructure.clock import FakeClock  # noqa: E402
from app.infrastructure.fake_tdx import FIXTURE_DATA_TIME, FakeTdxTransport  # noqa: E402
from app.main import create_app  # noqa: E402

OUT_DIR = REPO_ROOT / "frontend" / "tests" / "fixtures" / "api-snapshots"


def _client(include_late: bool = False) -> TestClient:
    from datetime import datetime

    settings = Settings(app_env="test", tdx_mode="fixture")
    clock = FakeClock(datetime.fromisoformat(FIXTURE_DATA_TIME))
    app = create_app(settings, clock=clock, transport=FakeTdxTransport(include_late=include_late), prewarm=False,
                     configure_logs=False)
    return TestClient(app)


def _get(c: TestClient, path: str, scenario: str | None = None) -> Any:
    r = c.get(path, headers={"X-Fixture-Scenario": scenario} if scenario else {})
    if r.status_code != 200:
        raise RuntimeError(f"{path}（情境 {scenario}）回 {r.status_code}：{r.text[:200]}")
    return r.json()


def build() -> dict[str, Any]:
    files: dict[str, Any] = {}
    with _client() as c:
        files["highways.json"] = _get(c, "/api/v1/highways")
        files["geometry.json"] = _get(c, "/api/v1/geometry")
        scenarios = c.app.state.services.datasets.scenarios  # type: ignore[attr-defined]
        for h in HIGHWAYS:
            files[f"status-{h}.json"] = _get(c, f"/api/v1/highways/{h}/status")
            for scn in scenarios:
                files[f"status-{h}-scn{scn}.json"] = _get(c, f"/api/v1/highways/{h}/status", scn)
    with _client(include_late=True) as c:
        files["status-3-late.json"] = _get(c, "/api/v1/highways/3/status")
    files["manifest.json"] = {
        "_note": "由 backend/tools/snapshot_api_fixtures.py 產生；只供 Vitest（FakeApi），E2E 不使用。勿手改。",
        "source": "fixtures/prototype-v7（FakeTdxTransport，APP_ENV=test TDX_MODE=fixture）",
        "dataTime": FIXTURE_DATA_TIME,
        "scenarios": list(scenarios),
        "files": sorted(k for k in files if k != "manifest.json"),
        "late": "status-3-late.json 含 EV late 事件（N1）；其餘檔案不含",
    }
    return files


def render(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="只比對現有快照，不寫檔")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    args = ap.parse_args(argv)
    files = build()
    if args.check:
        stale = [n for n, body in files.items()
                 if not (args.out / n).is_file() or (args.out / n).read_text(encoding="utf-8") != render(body)]
        extra = sorted(p.name for p in args.out.glob("*.json") if p.name not in files) if args.out.is_dir() else []
        for n in stale:
            print(f"過期或缺檔：{n}")
        for n in extra:
            print(f"多餘檔案：{n}")
        return 1 if stale or extra else 0
    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob("*.json"):
        if old.name not in files:
            old.unlink()
    for name, body in files.items():
        (args.out / name).write_text(render(body), encoding="utf-8")
    print(f"已寫入 {len(files)} 個檔案到 {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
