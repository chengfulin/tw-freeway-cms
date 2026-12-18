"""008 T008：agent 群組整合測試的輔助（US1～US5；research R-12、R-19）。

組法同 test_fixture_v7_end_to_end.py：create_app(..., transport=FakeTdxTransport 衍生, prewarm=False,
configure_logs=False)，另注入 FakeClock。AgentTdxTransport 在 FakeTdxTransport（prototype-v7）之上：

- 交流道靜態資料（section）預設以 tests/agent_places.py 的 AGENT_PLACES 覆寫（驗收情境引用 spec 的里程數字）；
  places=None 時沿用 v7。VD 靜態（國 1 高架段 11.7–69.3K）沿用 v7。
- 即時看板（cms_live）只含 board() 放入的訊息；with_fixture_live=True 時另含 v7 的全部看板訊息。
  CMS 靜態只含用到的看板（with_fixture_live 時含 v7 看板）。
- calls：各資料集的取數次數（US4-5「不再向 TDX 取數」）。
- fail(dataset)／recover(dataset)：指定資料集取數失敗（TdxError 503；US4-2、US4-3）。
- data_time：即時資料的資料時間（ISO 8601）；None＝省略根層與各筆 UpdateTime（US4：無資料時間）。
- 不宣告情境（scenarios＝()）：agent 群組不讀 X-Fixture-Scenario（R-19）。

agent 群組的看板訊息由 board() 指定國道、方向、里程與原文；同一個看板可放多則。
"""

from __future__ import annotations

import copy
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from fastapi.testclient import TestClient

from app.config import Settings
from app.infrastructure.clock import FakeClock
from app.infrastructure.fake_tdx import (
    ELEVATED_ROAD_ID,
    ELEVATED_ROAD_NAME,
    FIXTURE_DATA_TIME,
    ROAD_IDS,
    ROAD_NAMES,
    FakeTdxTransport,
    mile,
)
from app.infrastructure.tdx_client import TdxError
from app.main import create_app
from tests.agent_places import AGENT_PLACES


@dataclass
class _Board:
    cid: str
    static: dict[str, Any]
    texts: list[tuple[str, int]] = field(default_factory=list)  # (原文, TDX Type)


class AgentTdxTransport(FakeTdxTransport):
    scenarios: tuple[str, ...] = ()

    def __init__(self, *, places: dict[str, dict[str, float]] | None = AGENT_PLACES,
                 with_fixture_live: bool = False, data_time: str | None = FIXTURE_DATA_TIME) -> None:
        super().__init__(include_late=False)
        self.scenarios = ()
        self.places = places
        self.with_fixture_live = with_fixture_live
        self.data_time = data_time
        self.calls: Counter[str] = Counter()
        self.failing: set[str] = set()
        self._boards: dict[str, _Board] = {}

    # ---------- 設定 ----------

    def board(self, highway: str, direction: str | None, km: float, *texts: str, elevated: bool = False,
              type_: int = 0) -> str:
        """在指定國道、方向（None＝看板無方向資料）、里程的看板放入原文；回傳看板 CMSID。"""
        d = direction or "X"
        cid = f"CMS-N{highway}{'H' if elevated else ''}-{d}-{km:.1f}-M{'-高架' if elevated else ''}"
        b = self._boards.get(cid)
        if b is None:
            b = self._boards[cid] = _Board(cid, {
                "CMSID": cid,
                "RoadID": ELEVATED_ROAD_ID if elevated else ROAD_IDS[highway],
                "RoadName": ELEVATED_ROAD_NAME if elevated else ROAD_NAMES[highway],
                "RoadDirection": direction or "",
                "LocationMile": mile(km),
            })
        b.texts.extend((t, type_) for t in texts)
        return cid

    def clear_boards(self) -> None:
        self._boards.clear()

    def fail(self, *datasets: str) -> None:
        self.failing.update(datasets)

    def recover(self, *datasets: str) -> None:
        self.failing.difference_update(datasets or tuple(self.failing))

    # ---------- TdxTransport ----------

    async def fetch(self, dataset: str, scenario: str | None = None) -> Any:
        self.calls[dataset] += 1
        if dataset in self.failing:
            raise TdxError(dataset, 503, "http")
        if dataset == "section" and self.places is not None:
            return {"UpdateTime": FIXTURE_DATA_TIME,
                    "Sections": self._sections({h: {"ic": list(t.items())} for h, t in self.places.items()})}
        if dataset == "cms_static":
            base = await super().fetch("cms_static") if self.with_fixture_live else {"CMSs": []}
            return {"UpdateTime": FIXTURE_DATA_TIME,
                    "CMSs": [*base["CMSs"], *(copy.deepcopy(b.static) for b in self._boards.values())]}
        if dataset == "cms_live":
            return self._live_now()
        return await super().fetch(dataset, scenario)

    def _live_now(self) -> dict[str, Any]:
        lives: list[dict[str, Any]] = []
        if self.with_fixture_live:
            lives = copy.deepcopy(self._live[None]["CMSLives"])
        for b in self._boards.values():
            lives.append({"CMSID": b.cid, "Status": 0, "Messages": [{"Type": ty, "Text": t} for t, ty in b.texts],
                          "UpdateTime": self.data_time})
        body: dict[str, Any] = {"UpdateTime": self.data_time, "CMSLives": lives}
        if self.data_time is None:
            body.pop("UpdateTime")
            for rec in lives:
                rec.pop("UpdateTime", None)
        return body


def make_agent_client(transport: AgentTdxTransport | None = None, *, clock: FakeClock | None = None,
                      **settings: Any) -> TestClient:
    """以 AgentTdxTransport 與 FakeClock（預設 2026-12-12 08:43 台北＝fixture 資料時間）組 TestClient。

    settings 覆寫 Settings 欄位（如 rate_limit_per_minute、app_env）；用 `with make_agent_client(...) as c:`。
    transport 與 clock 可由 c.app.state 之外的變數直接操作（同一物件）。"""
    transport = transport if transport is not None else AgentTdxTransport()
    clock = clock if clock is not None else FakeClock()
    kw: dict[str, Any] = {"app_env": "test", "tdx_mode": "fixture", **settings}
    return TestClient(create_app(Settings(**kw), clock=clock, transport=transport, prewarm=False,
                                 configure_logs=False))
