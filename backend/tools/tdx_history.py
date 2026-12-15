"""TDX 歷史 CMS 即時資料：取整天資料，並以正式判讀流程逐快照檢查 006 S-02。

取數（每天 08:00 更新到前一天；一天約 260 MB，Meta 查詢也計入限流）：
    TDX_CLIENT_ID=... TDX_CLIENT_SECRET=... uv run python tools/tdx_history.py fetch 2026-12-15 [--dir DIR]
  - 歷史即時：/api/historical/v2/Historical/Road/Traffic/Live/CMS/Freeway?Dates=<日>&$format=JSONL
    → <DIR>/cmslive-<日>.jsonl
  - 靜態（看板、Section、VD）：取「目前」的 basic API 各一次 → <DIR>/static-<日>.json（已存在則不重取）
檢查（不需憑證）：
    uv run python tools/tdx_history.py check 2026-12-15 [--dir DIR]
  依 InfoTime 分快照，每個快照跑 make_message → build_status（與 status_service.interpret_live 相同），
  彙整各快照出現過的事件與訊息，輸出 S-02 各項與 Type × 分類統計（Markdown）。

存取控制（避免 TDX 限流）：已存在的檔案不重取（--force 才重取）、不查 Meta、每次 HTTP 請求（含取 token）
間隔至少 MIN_INTERVAL_SEC 秒；429 依 Retry-After（無則 RATE_LIMIT_WAIT_SEC）等待後重試，最多 MAX_RETRIES 次。
機密只從環境變數讀取（§CP-2）；不輸出 token。DIR 預設 backend/.tdx-history/（已列入 .gitignore）。
注意：靜態資料取的是執行當下的版本，不是歷史版本；看板或交流道異動時判讀可能與當天不同。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.domain.events import build_status, is_exit_event, make_message  # noqa: E402
from app.domain.interpret import DETOUR_LEVEL, LANE_WORD  # noqa: E402
from app.domain.places import load_places  # noqa: E402
from app.domain.polylines import elevated_ranges, load_polylines  # noqa: E402
from app.infrastructure.tdx_adapters import parse_cms_live, parse_cms_static, parse_sections, parse_vds  # noqa: E402

AUTH_URL = "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token"
BASIC_URL = "https://tdx.transportdata.tw/api/basic"
HISTORICAL_LIVE_URL = "https://tdx.transportdata.tw/api/historical/v2/Historical/Road/Traffic/Live/CMS/Freeway"
STATIC_PATHS = {
    "cms_static": "/v2/Road/Traffic/CMS/Freeway",
    "section": "/v2/Road/Traffic/Section/Freeway",
    "vd_static": "/v2/Road/Traffic/VD/Freeway",
}
DEFAULT_DIR = Path(__file__).resolve().parents[1] / ".tdx-history"
EXAMPLES = 5
MIN_INTERVAL_SEC = 5.0
RATE_LIMIT_WAIT_SEC = 60.0
MAX_RETRIES = 2


class HistoryError(Exception):
    """可預期的失敗；訊息不含機密。"""


# ---------- 取數 ----------

class _Throttled:
    """所有 TDX 請求經此送出：請求間隔 ≥ MIN_INTERVAL_SEC；429 等待後重試（最多 MAX_RETRIES 次）。"""

    def __init__(self, client: httpx.Client) -> None:
        self._client = client
        self._last = 0.0
        self.calls = 0

    def _wait(self) -> None:
        delay = self._last + MIN_INTERVAL_SEC - time.monotonic()
        if delay > 0:
            time.sleep(delay)

    def send(self, method: str, url: str, *, stream: bool = False, **kw: Any) -> httpx.Response:
        for attempt in range(MAX_RETRIES + 1):
            self._wait()
            req = self._client.build_request(method, url, **kw)
            resp = self._client.send(req, stream=stream)
            self._last = time.monotonic()
            self.calls += 1
            if resp.status_code != 429 or attempt == MAX_RETRIES:
                return resp
            resp.close()
            retry_after = resp.headers.get("Retry-After", "")
            wait = float(retry_after) if retry_after.isdigit() else RATE_LIMIT_WAIT_SEC
            print(f"  429 限流，{wait:.0f} 秒後重試（{attempt + 1}/{MAX_RETRIES}）", file=sys.stderr)
            time.sleep(wait)
        raise AssertionError("unreachable")


def _token(api: _Throttled) -> str:
    cid, secret = os.environ.get("TDX_CLIENT_ID"), os.environ.get("TDX_CLIENT_SECRET")
    if not cid or not secret:
        raise HistoryError("缺少環境變數 TDX_CLIENT_ID／TDX_CLIENT_SECRET")
    resp = api.send("POST", AUTH_URL, data={"grant_type": "client_credentials", "client_id": cid,
                                            "client_secret": secret})
    if resp.status_code != 200:
        raise HistoryError(f"取 token 失敗：HTTP {resp.status_code}")
    token = resp.json().get("access_token")
    if not token:
        raise HistoryError("取 token 失敗：回應無 access_token")
    return token


def fetch(date: str, out_dir: Path, *, force: bool = False) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    static_file = out_dir / f"static-{date}.json"
    live_file = out_dir / f"cmslive-{date}.jsonl"
    need_static = force or not static_file.exists()
    need_live = force or not live_file.exists()
    if not (need_static or need_live):
        print(f"{static_file.name}、{live_file.name} 已存在，不重取（要重取請加 --force）")
        return
    with httpx.Client(timeout=httpx.Timeout(600)) as client:
        api = _Throttled(client)
        auth = {"Authorization": f"Bearer {_token(api)}"}
        if need_static:
            static = {}
            for name, path in STATIC_PATHS.items():
                resp = api.send("GET", BASIC_URL + path, params={"$format": "JSON"}, headers=auth)
                if resp.status_code != 200:
                    raise HistoryError(f"{name} 取數失敗：HTTP {resp.status_code}")
                static[name] = resp.json()
            static_file.write_text(json.dumps(static, ensure_ascii=False), encoding="utf-8")
            print(f"靜態資料 → {static_file}")
        if need_live:
            resp = api.send("GET", HISTORICAL_LIVE_URL, stream=True, params={"Dates": date, "$format": "JSONL"},
                            headers=auth)
            try:
                if resp.status_code != 200:
                    raise HistoryError(f"歷史即時取數失敗：HTTP {resp.status_code}")
                size = 0
                tmp = live_file.with_suffix(".part")
                with tmp.open("wb") as fh:
                    for chunk in resp.iter_bytes():
                        fh.write(chunk)
                        size += len(chunk)
            finally:
                resp.close()
            if size < 1024:
                tmp.unlink(missing_ok=True)
                raise HistoryError(f"歷史即時資料過小（{size} bytes）：{date} 可能尚未釋出（每天 08:00 更新到前一天）")
            tmp.replace(live_file)
            print(f"歷史即時 → {live_file}（{size / 1e6:.0f} MB）")
        print(f"TDX 請求共 {api.calls} 次")


# ---------- 檢查 ----------

def _snapshots(live_file: Path) -> dict[str, list[dict[str, Any]]]:
    snaps: dict[str, list[dict[str, Any]]] = defaultdict(list)
    with live_file.open(encoding="utf-8-sig") as fh:
        for line in fh:
            if line.strip():
                rec = json.loads(line)
                snaps[rec.get("InfoTime") or rec.get("DataCollectTime") or ""].append(rec)
    return snaps


_RE_RANGE_LANE = re.compile(rf"(?<![\d.])\d+(?:\.\d+)?\s*[-~至]\s*\d+(?:\.\d+)?(?!\d)\s*{LANE_WORD}")
_RE_DETOUR = re.compile(DETOUR_LEVEL)
_RE_LABEL_RESIDUE = re.compile(r"^(?:交通|維護)")


def _overlaps(lo: float, hi: float, ranges: list[tuple[float, float]]) -> bool:
    lo, hi = sorted((lo, hi))
    return any(lo <= r_hi and hi >= r_lo for r_lo, r_hi in ranges)


def check(date: str, out_dir: Path) -> None:
    static = json.loads((out_dir / f"static-{date}.json").read_text(encoding="utf-8"))
    boards = parse_cms_static(static["cms_static"])
    places = load_places(parse_sections(static["section"]))
    ranges = elevated_ranges(load_polylines(parse_vds(static["vd_static"]), boards.values()))
    snaps = _snapshots(out_dir / f"cmslive-{date}.jsonl")

    msg_cache: dict[tuple[str, str, str | None], Any] = {}
    events: dict[str, Any] = {}  # event id → 最後一次出現的 Event
    msg_event: dict[tuple[str, str], set[str | None]] = defaultdict(set)  # (看板, 原文) → 出現過的 eventId
    msgs_seen: dict[tuple[str, str], Any] = {}
    type_x_cat: Counter[tuple[str | None, str]] = Counter()
    for recs in snaps.values():
        live = parse_cms_live({"CMSLives": recs}, boards)
        msgs = []
        for r in live.records:
            key = (r.board.id, r.text, r.type)
            if key not in msg_cache:
                msg_cache[key] = make_message(r.board, r.text, r.type, places, ranges)
                if msg_cache[key] is not None:
                    type_x_cat[(r.type, msg_cache[key].category)] += 1
            if msg_cache[key] is not None:
                msgs.append(msg_cache[key])
        evs, others = build_status(msgs, places)
        for e in evs:
            events[e.id] = e
        for m in msgs:
            msgs_seen[(m.board.id, m.text)] = m
        for o in others:
            msg_event[(o.board_id, o.text)].add(o.event_id)

    def ex(items: list[str]) -> str:
        return "；".join(f"「{t}」" for t in items[:EXAMPLES]) or "—"

    print(f"# {date} S-02 檢查（{len(snaps)} 個快照、{len(events)} 件事件、"
          f"{len(msg_cache)} 則（看板×原文×Type）訊息；高架段 {ranges}）\n")

    # 1 摘要不以「交通」「維護」開頭（CR-01）
    bad = sorted({e.summary for e in events.values() if _RE_LABEL_RESIDUE.match(e.summary)})
    print(f"1. 摘要以「交通／維護」開頭：{len(bad)} 則　{ex(bad)}")
    heads = Counter(e.summary.split(" ")[0][:4] for e in events.values() if e.summary)
    print(f"   摘要開頭前 10：{heads.most_common(10)}")

    # 2 n至n＋車道詞判出里程並成為事件（CR-02）
    lane = [(k, m) for k, m in msgs_seen.items() if m.where is not None and _RE_RANGE_LANE.search(m.text)
            and not re.search(r"\d\s*[Kk]", m.text)]
    no_km = sorted({m.text for _, m in lane if m.where.km_from is None})
    no_ev = sorted({m.text for k, m in lane if m.where.km_from is not None and msg_event.get(k) == {None}})
    print(f"2. 無 K「n至n＋車道詞」訊息 {len(lane)} 則：判不出里程 {len(no_km)}　{ex(no_km)}")
    print(f"   判出里程但未成事件 {len(no_ev)}　{ex(no_ev)}")

    # 3 改走句不判層別；高架段外無旗標推定的高架事件（CR-03）
    detour = sorted({e.text for e in events.values() if e.level == "elevated"
                     and any(_RE_DETOUR.search(s.text) and "平面" in _RE_DETOUR.sub("", s.text) for s in e.sources)})
    print(f"3. 「平面…改走高架」判為高架的事件：{len(detour)}　{ex(detour)}")
    outside = sorted({f"{e.text}（{e.km_from}–{e.km_to}K）" for e in events.values()
                      if e.highway == "1" and e.level == "elevated" and ranges
                      and not _overlaps(e.km_from, e.km_to, ranges)
                      and not any("高架" in _RE_DETOUR.sub("", s.text) for s in e.sources)})
    print(f"   高架段外、原文未寫高架的高架事件：{len(outside)}　{ex(outside)}")

    # 4 出口事故成為事故事件（CR-04）
    exit_acc = [(k, m) for k, m in msgs_seen.items() if m.category == "accident" and is_exit_event(m)]
    missed = sorted({m.text for k, m in exit_acc if msg_event.get(k) == {None}})
    print(f"4. 出口事故訊息 {len(exit_acc)} 則（{len({m.text for _, m in exit_acc})} 種原文），未成事件 {len(missed)}"
          f"　{ex(sorted({m.text for _, m in exit_acc}))}")

    # 參考：Type × 分類（以看板×原文×Type 去重）
    cats = ["travel_time", "congestion", "accident", "obstacle", "work", "weather", "advisory"]
    print("\n| Type | " + " | ".join(cats) + " |\n|" + "---|" * (len(cats) + 1))
    for t in sorted({t for t, _ in type_x_cat}, key=str):
        print(f"| {t} | " + " | ".join(str(type_x_cat[(t, c)]) for c in cats) + " |")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["fetch", "check"])
    ap.add_argument("date", help="yyyy-MM-dd")
    ap.add_argument("--dir", type=Path, default=DEFAULT_DIR)
    ap.add_argument("--force", action="store_true", help="fetch：已存在的檔案也重取")
    args = ap.parse_args(argv)
    try:
        if args.command == "fetch":
            fetch(args.date, args.dir, force=args.force)
        else:
            check(args.date, args.dir)
    except HistoryError as exc:
        print(f"錯誤：{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
