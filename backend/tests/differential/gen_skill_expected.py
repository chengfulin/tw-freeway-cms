"""008：以現行 tw-freeway-cms skill 產生 agent 群組的期望檔 skill_expected.json（research R-11、R-12；SC-001、SC-006）。

用法（於 backend/）：

    TW_FREEWAY_CMS_SKILL_PATH=<skills repo>/skills/tw-freeway-cms/scripts \\
        uv run python tests/differential/gen_skill_expected.py

skill 來源為 `chengfulin/skills` commit 6ad45f6 的 `skills/tw-freeway-cms/scripts/`（repo 外，唯讀）。輸入是
`fixtures/prototype-v7` 經 FakeTdxTransport 產生的 TDX 資料：靜態資料以後端 adapter 解析一次，再轉成 skill 的形狀；
即時資料以後端 parse_cms_live 取得（看板、原文、Type），雙方各自呼叫自己的 make_message（不經 skill 的 parse_live，
比對的是判讀、選取與合併，不是取數）。查詢集合為 research R-11（四條國道從 ceil(min) 起每 20 公里一段，雙向與兩個
單向）加上 US1、US2 驗收情境的查詢形狀；skill 側以 skill 自己的 resolve_query 解析參數。US2 的名稱查詢只收
skill 能解析、且範圍不超出國道端點者（超出時後端截斷、skill 報錯，是刻意差異 DEC-5）。

places 部分（SC-006）：prototype-v7 交流道表的每個名稱（不指定國道）、US5 驗收情境的查詢形狀，以及每條國道從
ceil(min) 起每 10 公里與終點的國道＋里程；skill 側為 cmd_places，其 load_static 暫時換成回傳同一份交流道表。

本檔也提供 test_agent_vs_skill.py 共用的輔助：載入 skill、靜態資料轉換、查詢集合、skill 輸出轉契約欄位名稱。
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import importlib.util
import json
import math
import os
import sys
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType
from typing import Any

BACKEND = Path(__file__).resolve().parents[2]
if str(BACKEND) not in sys.path:  # 直接以 python 執行本檔時
    sys.path.insert(0, str(BACKEND))

from app.domain.events import make_message  # noqa: E402
from app.domain.models import Board, BoardMessage  # noqa: E402
from app.domain.places import highway_range, load_places  # noqa: E402
from app.domain.polylines import elevated_ranges, load_polylines  # noqa: E402
from app.domain.query import parse_km  # noqa: E402
from app.infrastructure.tdx_adapters import (  # noqa: E402
    LiveRecord,
    parse_cms_live,
    parse_cms_static,
    parse_sections,
    parse_vds,
)

SKILL_ENV = "TW_FREEWAY_CMS_SKILL_PATH"
EXPECTED_PATH = Path(__file__).resolve().parent / "skill_expected.json"
SKILL_COMMIT = "6ad45f6"
SEGMENT_KM = 20
DIRECTION_CHOICES: dict[str, tuple[str | None, ...]] = {  # None＝不給 direction（雙向）
    "1": (None, "N", "S"), "2": (None, "W", "E"), "3": (None, "N", "S"), "5": (None, "N", "S")}

# US1 驗收情境的查詢形狀（以 prototype-v7 的資料執行；超出 v7 國道範圍者略過）
US1_QUERIES: tuple[dict[str, str], ...] = (
    {"highway": "5", "from": "40", "to": "53", "direction": "S"},  # US1-1
    {"highway": "5", "from": "0", "to": "30", "direction": "S"},  # US1-2
    {"highway": "1", "from": "107", "to": "108"},  # US1-3
    {"highway": "1", "from": "108", "to": "107"},
    {"highway": "1", "from": "10", "to": "40"},  # US1-4、quickstart §4
    {"highway": "3", "from": "33", "to": "35"},  # US1-6
    {"highway": "3", "from": "33", "to": "35", "direction": "N"},  # 單向（無方向看板仍列入）
    {"highway": "1", "from": "100", "to": "130", "direction": "N"},  # US1-8
    {"highway": "1", "from": "100", "to": "130", "direction": "S"},
    {"highway": "3", "from": "35", "to": "40"},  # 端點相接
    {"highway": "3", "from": "34", "to": "34"},  # 起迄相同
)

# US2 驗收情境的查詢形狀（名稱取 prototype-v7 交流道表；skill 無法解析或超出國道端點者略過）
US2_QUERIES: tuple[dict[str, str], ...] = (
    {"from": "汐止", "to": "林口"},  # US2-1
    {"from": "林口", "to": "汐止"},  # US2-2
    {"from": "汐止", "to": "林口", "direction": "both"},  # US2-3
    {"from": "汐止", "to": "林口", "direction": "N"},
    {"from": "林口", "to": "50"},  # US2-4
    {"highway": "1", "from": "林口", "to": "50"},
    {"highway": "1", "at": "台中", "radiusKm": "5"},  # US2-5
    {"at": "台中"},
    {"highway": "1", "at": "臺中"},  # US2-6
    {"at": "台中交流道"},
    {"from": "新竹系統交流道", "to": "台中"},
    {"highway": "3", "from": "33.5", "to": "35"},  # US2-8（K 寫法由單元、整合測試涵蓋；skill 只收數字）
    {"from": "坪林", "to": "宜蘭"},
    {"from": "大溪", "to": "鶯歌系統"},
    {"highway": "2", "from": "大園", "to": "南桃園"},
    {"highway": "5", "at": "頭城", "radiusKm": "2", "direction": "S"},
)


# US5 驗收情境的 places 查詢形狀（名稱與里程以 prototype-v7 的交流道表執行，結果可能與 spec 的數字不同）
US5_PLACES_QUERIES: tuple[dict[str, str], ...] = (
    {"name": "新竹系統"},  # US5-1
    {"name": "關西"},  # US5-2
    {"highway": "3", "km": "33"},  # US5-3
    {"name": "不存在"},  # US5-4
    {"name": "新竹系統", "highway": "3"},  # US5-6
    {"name": "臺中交流道"},  # 「臺」與結尾「交流道」
    {"name": "系統"},
    {"name": "交流道"},  # 去尾後為空：列出全部
    {"name": "交流道", "highway": "5"},
)
PLACES_KM_STEP = 10


# ---------- skill ----------

def skill_path() -> Path | None:
    raw = os.environ.get(SKILL_ENV)
    if not raw:
        return None
    p = Path(raw)
    return p if (p / "tw_freeway_cms.py").is_file() and (p / "boards.py").is_file() else None


def load_skill(scripts: Path) -> ModuleType:
    """以唯一模組名載入 skill 的 tw_freeway_cms.py（它以頂層名稱 import tdx、boards）；載入後還原 sys.path 與
    sys.modules 中的 tdx、boards，避免影響其他測試。"""
    saved = {k: sys.modules.get(k) for k in ("tdx", "boards")}
    sys.path.insert(0, str(scripts))
    try:
        spec = importlib.util.spec_from_file_location("_skill_tw_freeway_cms", scripts / "tw_freeway_cms.py")
        assert spec is not None and spec.loader is not None
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path.remove(str(scripts))
        for k, v in saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


# ---------- 相同輸入 ----------

@dataclass
class Static:
    """後端 adapter 解析一次的靜態資料；skill 側以 skill_board 轉換看板。"""

    boards: dict[str, Board]
    places: dict[str, dict[str, float]]
    ranges: tuple[tuple[float, float], ...]


def static_from_tdx(cms_static: Any, section: Any, vd_static: Any) -> Static:
    boards = parse_cms_static(cms_static)
    places = load_places(parse_sections(section))
    ranges = tuple(elevated_ranges(load_polylines(parse_vds(vd_static), boards.values())))
    return Static(boards=boards, places=places, ranges=ranges)


@dataclass
class Messages:
    """同一批（看板、原文、Type）在兩側各自 make_message 的結果；依（看板 id、原文、Type）記憶判讀結果。"""

    static: Static
    skill: ModuleType | None
    _cache: dict[tuple[str, str, str | None], tuple[BoardMessage | None, Any]] = field(default_factory=dict)

    def skill_board(self, b: Board) -> Any:
        assert self.skill is not None
        return self.skill.Board(b.id, b.highway, b.elevated, b.direction, b.km)

    def of(self, records: Iterable[LiveRecord]) -> tuple[list[BoardMessage], list[Any]]:
        backend: list[BoardMessage] = []
        skill: list[Any] = []
        st = self.static
        for r in records:
            key = (r.board.id, r.text, r.type)
            if key not in self._cache:
                ours = make_message(r.board, r.text, r.type, st.places, st.ranges)
                theirs = (self.skill.make_message(self.skill_board(r.board), r.text, r.type, st.places,
                                                  list(st.ranges)) if self.skill is not None else None)
                self._cache[key] = (ours, theirs)
            ours, theirs = self._cache[key]
            if ours is not None:
                backend.append(ours)
            if theirs is not None:
                skill.append(theirs)
        return backend, skill


# ---------- 查詢集合 ----------

def _km(x: float) -> str:
    return format(x, "g")


def segment_queries(places: dict[str, dict[str, float]]) -> list[dict[str, str]]:
    """research R-11：四條國道各自從 ceil(min) 起每 20 公里一段（最後一段截到 max），每段雙向與兩個單向。"""
    out: list[dict[str, str]] = []
    for hw, choices in DIRECTION_CHOICES.items():
        lo_km, hi_km = highway_range(places, hw)
        start = math.ceil(lo_km)
        while start < hi_km:
            end = min(start + SEGMENT_KM, hi_km)
            for d in choices:
                q = {"highway": hw, "from": _km(start), "to": _km(end)}
                if d is not None:
                    q["direction"] = d
                out.append(q)
            start += SEGMENT_KM
    return out


def in_range(q: dict[str, str], places: dict[str, dict[str, float]]) -> bool:
    lo, hi = highway_range(places, q["highway"])
    return all(lo <= float(q[k]) <= hi for k in ("from", "to"))


# ---------- skill 側 ----------

def skill_args(q: dict[str, str]) -> argparse.Namespace:
    """契約參數 → skill 的 CLI 參數：from／to／at 以後端 parse_km 分成里程（--*-km）或名稱（--*-place），
    direction 為 both 時用 --both-dirs，radiusKm 省略時為 3。"""
    def split(key: str) -> tuple[float | None, str | None]:
        v = q.get(key)
        if v is None:
            return None, None
        km = parse_km(v)
        return (km, None) if km is not None else (None, v)

    (from_km, from_place), (to_km, to_place), (km, place) = split("from"), split("to"), split("at")
    d = q.get("direction")
    return argparse.Namespace(road=q.get("highway"), dir=None if d == "both" else d, both_dirs=d == "both",
                              from_km=from_km, to_km=to_km, from_place=from_place, to_place=to_place,
                              km=km, place=place, radius_km=float(q.get("radiusKm", "3")))


def skill_query(skill: ModuleType, q: dict[str, str], places: dict[str, dict[str, float]]) -> tuple:
    """以 skill 自己的 resolve_query 解析 → (國道, 方向清單, lo, hi)；無法解析時拋 skill 的 QueryError。"""
    return skill.resolve_query(skill_args(q), places)


def skill_resolvable_in_range(skill: ModuleType, q: dict[str, str], places: dict[str, dict[str, float]]) -> bool:
    """skill 能解析且範圍在國道端點內（端點外後端截斷、skill 報錯或不截，屬 DEC-5 的刻意差異）。"""
    try:
        road, _, lo, hi = skill_query(skill, q, places)
    except skill.QueryError:
        return False
    min_km, max_km = highway_range(places, road)
    return min_km <= lo and hi <= max_km


def skill_conditions(skill: ModuleType, msgs: Sequence[Any], q: dict[str, str],
                     places: dict[str, dict[str, float]]) -> dict[str, Any]:
    """skill 的 query＋select 輸出，欄位改為契約名稱（road→highway、km_from→kmFrom、board_km→boardKm、
    place_km→placeKm、about_road→aboutRoad；skill 省略的 placeKm／aboutRoad 補 null）。"""
    road, directions, lo, hi = skill_query(skill, q, places)
    events, messages = skill.select(list(msgs), places[road], road, directions, lo, hi)
    return {
        "query": {"highway": road, "directions": list(directions), "km": [lo, hi],
                  "near": skill.near_places(places[road], lo, hi)},
        "events": [{"category": e["category"], "direction": e["direction"], "level": e["level"],
                    "kmFrom": e["km_from"], "kmTo": e["km_to"], "near": list(e["near"]), "boards": e["boards"],
                    "texts": list(e["texts"])} for e in events],
        "messages": [{"category": m["category"], "direction": m["direction"], "text": m["text"],
                      "boardKm": list(m["board_km"]), "placeKm": m.get("place_km"),
                      "aboutRoad": m.get("about_road")} for m in messages],
    }


def place_rows(rows: Iterable[tuple[str, str, float]]) -> list[dict[str, Any]]:
    """(國道, 名稱, 里程) → 契約 Place 物件。"""
    return [{"highway": h, "name": n, "km": k} for h, n, k in rows]


@contextlib.contextmanager
def skill_static(skill: ModuleType, places: dict[str, dict[str, float]]) -> Iterator[None]:
    """cmd_places 讀 skill 自己的 data/static.json；期間把 load_static 換成回傳指定交流道表。

    pytest 中改用 monkeypatch。"""
    orig = skill.load_static
    skill.load_static = lambda: {"places": places}
    try:
        yield
    finally:
        skill.load_static = orig


def skill_places(skill: ModuleType, q: dict[str, str]) -> list[dict[str, Any]]:
    """skill 的 cmd_places（load_static 須已換成同一份交流道表）→ 契約 Place 清單。

    名稱查詢依（國道、里程、名稱）排序後回傳（skill 依國道分組、組內依表的順序，比對的是集合）；里程查詢依 skill
    的 before、after 順序，沒有者略過。km 以後端 parse_km 換成數字（skill 只收數字）。"""
    km = parse_km(q["km"]) if "km" in q else None
    out = skill.cmd_places(argparse.Namespace(road=q.get("highway"), km=km, name=q.get("name")))
    if km is not None:
        return place_rows((out["road"], *stop) for stop in (out["before"], out["after"]) if stop is not None)
    rows = [(r, n, k) for r, hits in out["places"].items() for n, k in hits.items()]
    return place_rows(sorted(rows, key=lambda p: (p[0], p[2], p[1])))


def places_queries(places: dict[str, dict[str, float]]) -> list[dict[str, str]]:
    """期望檔的 places 查詢：每個名稱（不指定國道）、US5 形狀、每條國道每 10 公里與終點的國道＋里程；重複者只留一次。"""
    names = list(dict.fromkeys(n for table in places.values() for n in table))
    out: list[dict[str, str]] = [{"name": n} for n in names]
    out += [q for q in US5_PLACES_QUERIES if "km" not in q or in_range({"from": q["km"], "to": q["km"],
                                                                        "highway": q["highway"]}, places)]
    for hw in DIRECTION_CHOICES:
        lo_km, hi_km = highway_range(places, hw)
        kms = [*range(math.ceil(lo_km), math.floor(hi_km) + 1, PLACES_KM_STEP), hi_km]
        out += [{"highway": hw, "km": _km(k)} for k in dict.fromkeys(float(k) for k in kms)]
    return list({tuple(q.items()): q for q in out}.values())  # 去重；dict 保留第一次出現的位置


# ---------- prototype-v7 ----------

def fixture_inputs() -> tuple[Static, tuple[LiveRecord, ...]]:
    """prototype-v7 經 FakeTdxTransport（include_late=False）的靜態資料與即時看板紀錄。"""
    from app.infrastructure.fake_tdx import FakeTdxTransport

    t = FakeTdxTransport()

    async def fetch_all() -> list[Any]:
        return [await t.fetch(n) for n in ("cms_static", "section", "vd_static", "cms_live")]

    cms_static, section, vd_static, cms_live = asyncio.run(fetch_all())
    static = static_from_tdx(cms_static, section, vd_static)
    return static, parse_cms_live(cms_live, static.boards).records


def fixture_queries(places: dict[str, dict[str, float]], skill: ModuleType) -> list[dict[str, str]]:
    return [*segment_queries(places), *(q for q in US1_QUERIES if in_range(q, places)),
            *(q for q in US2_QUERIES if skill_resolvable_in_range(skill, q, places))]


def generate(skill: ModuleType) -> dict[str, Any]:
    static, records = fixture_inputs()
    _, skill_msgs = Messages(static, skill).of(records)
    with skill_static(skill, static.places):
        places = [{"args": q, "places": skill_places(skill, q)} for q in places_queries(static.places)]
    return {
        "_comment": ("008 research R-12：以 prototype-v7 跑 tw-freeway-cms skill（chengfulin/skills "
                     f"{SKILL_COMMIT}）的 resolve_query＋select 與 cmd_places 產生；重產見 gen_skill_expected.py。"),
        "conditions": [{"args": q, **skill_conditions(skill, skill_msgs, q, static.places)}
                       for q in fixture_queries(static.places, skill)],
        "places": places,
    }


def main() -> int:
    scripts = skill_path()
    if scripts is None:
        print(f"請以 {SKILL_ENV} 指向 skill 的 scripts/ 目錄（chengfulin/skills {SKILL_COMMIT}）", file=sys.stderr)
        return 1
    out = generate(load_skill(scripts))
    EXPECTED_PATH.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{EXPECTED_PATH.name}：conditions {len(out['conditions'])} 筆、places {len(out['places'])} 筆查詢")
    return 0


if __name__ == "__main__":
    sys.exit(main())
