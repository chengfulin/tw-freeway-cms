"""TDX 端點／欄位冒煙腳本（T001；research R-2、quickstart §7）。

以 OIDC client credentials 取 token，對 CMS 靜態、CMS 即時、Section、VD 靜態四個 Freeway 資料集
各取一次，輸出實際 HTTP 狀態、根層鍵、欄位大小寫、Messages 巢狀結構、UpdateTime 位置與國 2／3／5
的 RoadName 字串；並截取小樣本寫入 backend/tests/fixtures/tdx_samples/，結論寫入同目錄 README.md。

機密只從環境變數讀取（§CP-2、FR-007）：TDX_CLIENT_ID、TDX_CLIENT_SECRET 由執行此腳本的 shell 設定，
不寫入任何檔案；寫檔前以程式斷言樣本字串不含兩個環境變數值與 access token。腳本不輸出 token。

用法（backend/ 目錄）：
    TDX_CLIENT_ID=... TDX_CLIENT_SECRET=... uv run python tools/tdx_smoke.py [--no-write]

結束碼：0＝四個資料集皆 200；1＝有資料集失敗；2＝缺少必要環境變數或取 token 失敗。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

DEFAULT_BASE_URL = "https://tdx.transportdata.tw/api/basic"
DEFAULT_AUTH_URL = "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token"
SAMPLES_DIR = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "tdx_samples"

DATASETS: dict[str, str] = {
    "cms_static": "/v2/Road/Traffic/CMS/Freeway?$format=JSON",
    "cms_live": "/v2/Road/Traffic/Live/CMS/Freeway?$format=JSON",
    "section": "/v2/Road/Traffic/Section/Freeway?$format=JSON",
    "vd_static": "/v2/Road/Traffic/VD/Freeway?$format=JSON",
}

# research R-2 預期欄位（以點號表示巢狀）
EXPECTED_FIELDS: dict[str, list[str]] = {
    "cms_static": [
        "CMSID", "RoadID", "RoadName", "RoadDirection", "LocationMile",
        "PositionLat", "PositionLon", "RoadSection.Start", "RoadSection.End",
    ],
    "cms_live": ["CMSID", "Messages", "UpdateTime"],
    "section": [
        "RoadID", "RoadName", "RoadSection.Start", "RoadSection.End", "SectionMile.StartKM", "SectionMile.EndKM",
    ],
    "vd_static": ["VDID", "RoadID", "RoadName", "LocationMile", "PositionLat", "PositionLon"],
}

# RoadID → 國道（同舊 freeway_cms.py ROADS）；國 2／3／5 的 RoadID 與聯絡道共用，須以 RoadName 排除
ROAD_IDS: dict[str, str] = {
    "000010": "1", "00001A": "1", "00001B": "1",
    "000020": "2", "000030": "3", "000050": "5",
}
SHARED_ROAD_IDS = ("000020", "000030", "000050")
PER_HIGHWAY = 3


class SmokeError(Exception):
    """可預期的失敗（缺變數、取 token 失敗）；訊息不含機密。"""


@dataclass
class DatasetReport:
    name: str
    path: str
    status: int | None = None
    error: str | None = None
    root_type: str | None = None
    root_keys: list[str] = field(default_factory=list)
    list_key: str | None = None
    count: int = 0
    record_keys: list[str] = field(default_factory=list)
    field_check: dict[str, str] = field(default_factory=dict)
    root_update_time: str | None = None
    record_update_time: bool = False
    messages_shape: str | None = None
    road_names: dict[str, list[str]] = field(default_factory=dict)


# ---------- 機密 ----------

def read_credentials(env: dict[str, str] | None = None) -> tuple[str, str]:
    env = os.environ if env is None else env
    missing = [k for k in ("TDX_CLIENT_ID", "TDX_CLIENT_SECRET") if not env.get(k)]
    if missing:
        raise SmokeError(
            "缺少環境變數 " + "、".join(missing) + "：請在執行本腳本的 shell 設定 TDX 一般會員的 client id／secret"
            "（不要寫入 .env.example 或任何檔案）。"
        )
    return env["TDX_CLIENT_ID"], env["TDX_CLIENT_SECRET"]


def assert_no_secrets(text: str, secrets: list[str]) -> None:
    """樣本字串不得含任何機密值（client id、secret、access token）。"""
    for s in secrets:
        if s and s in text:
            raise SmokeError("樣本內容含機密值，已中止寫檔")


# ---------- 取數 ----------

def fetch_token(client: httpx.Client, auth_url: str, client_id: str, client_secret: str) -> str:
    try:
        resp = client.post(
            auth_url,
            data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret},
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
    except httpx.HTTPError as exc:
        raise SmokeError(f"取 token 連線失敗：{type(exc).__name__}") from None
    if resp.status_code != 200:
        raise SmokeError(f"取 token 失敗：HTTP {resp.status_code}")
    try:
        token = resp.json().get("access_token")
    except ValueError:
        raise SmokeError("取 token 失敗：回應不是 JSON") from None
    if not token:
        raise SmokeError("取 token 失敗：回應無 access_token")
    return token


def find_records(body: Any) -> tuple[str | None, list[dict]]:
    if isinstance(body, list):
        return None, [r for r in body if isinstance(r, dict)]
    if isinstance(body, dict):
        for k, v in body.items():
            if isinstance(v, list) and v and all(isinstance(r, dict) for r in v):
                return k, v
    return None, []


def flatten_keys(obj: Any, prefix: str = "") -> set[str]:
    keys: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            p = f"{prefix}{k}"
            keys.add(p)
            if isinstance(v, dict):
                keys |= flatten_keys(v, p + ".")
    return keys


def check_fields(expected: list[str], actual: set[str]) -> dict[str, str]:
    lower = {k.lower(): k for k in actual}
    out = {}
    for f in expected:
        if f in actual:
            out[f] = "ok"
        elif f.lower() in lower:
            out[f] = f"大小寫不同：{lower[f.lower()]}"
        else:
            out[f] = "缺"
    return out


def describe_messages(records: list[dict]) -> str | None:
    for r in records:
        m = r.get("Messages")
        if m is None:
            continue
        if isinstance(m, list):
            first = next((x for x in m if isinstance(x, dict)), None)
            return f"list[{', '.join(sorted(first)) if first else '空'}]"
        if isinstance(m, dict):
            return f"dict{{{', '.join(f'{k}:{type(v).__name__}' for k, v in m.items())}}}"
        return type(m).__name__
    return None


def message_texts(rec: dict) -> list[str]:
    m = rec.get("Messages")
    if isinstance(m, dict):
        m = next((v for v in m.values() if isinstance(v, list)), [m])
    if not isinstance(m, list):
        return []
    return [str(x.get("Text", "")).strip() for x in m if isinstance(x, dict) and str(x.get("Text", "")).strip()]


def analyze(name: str, path: str, status: int, body: Any) -> tuple[DatasetReport, list[dict]]:
    rep = DatasetReport(name=name, path=path, status=status)
    rep.root_type = type(body).__name__
    if isinstance(body, dict):
        rep.root_keys = list(body)
        ut = body.get("UpdateTime")
        rep.root_update_time = str(ut) if ut is not None else None
    rep.list_key, records = find_records(body)
    rep.count = len(records)
    keys: set[str] = set()
    for r in records[:200]:
        keys |= flatten_keys(r)
    rep.record_keys = sorted(keys)
    rep.field_check = check_fields(EXPECTED_FIELDS[name], keys | {f"_root.{k}" for k in rep.root_keys})
    if name == "cms_live" and rep.field_check.get("UpdateTime") == "缺" and rep.root_update_time:
        rep.field_check["UpdateTime"] = "僅根層"
    rep.record_update_time = any("UpdateTime" in r for r in records[:200])
    if name == "cms_live":
        rep.messages_shape = describe_messages(records)
    names: dict[str, Counter] = defaultdict(Counter)
    for r in records:
        rid = str(r.get("RoadID", ""))
        if rid in SHARED_ROAD_IDS:
            names[rid][str(r.get("RoadName", ""))] += 1
    rep.road_names = {rid: [f"{n}（{c}）" for n, c in cnt.most_common()] for rid, cnt in sorted(names.items())}
    return rep, records


# ---------- 樣本 ----------

def highway_of(rec: dict) -> str | None:
    return ROAD_IDS.get(str(rec.get("RoadID", "")))


def pick_samples(records_by_ds: dict[str, list[dict]]) -> dict[str, list[dict]]:
    """國 1／2／3／5 各取數筆；Live 取有訊息的看板，靜態看板同時涵蓋這些看板。"""
    static = records_by_ds.get("cms_static", [])
    cms_hw = {str(r.get("CMSID")): highway_of(r) for r in static}
    out: dict[str, list[dict]] = {}

    live_pick: list[dict] = []
    per: Counter = Counter()
    for r in records_by_ds.get("cms_live", []):
        hw = cms_hw.get(str(r.get("CMSID")))
        if hw and message_texts(r) and per[hw] < PER_HIGHWAY:
            live_pick.append(r)
            per[hw] += 1
    out["cms_live"] = live_pick

    chosen_ids = {str(r.get("CMSID")) for r in live_pick}
    static_pick = [r for r in static if str(r.get("CMSID")) in chosen_ids]
    per = Counter(highway_of(r) for r in static_pick)
    elevated_seen = any(str(r.get("RoadID")) in ("00001A", "00001B") for r in static_pick)
    for r in static:
        hw = highway_of(r)
        if not hw or str(r.get("CMSID")) in chosen_ids:
            continue
        is_elev = str(r.get("RoadID")) in ("00001A", "00001B")
        if per[hw] < PER_HIGHWAY or (is_elev and not elevated_seen):
            static_pick.append(r)
            per[hw] += 1
            elevated_seen = elevated_seen or is_elev
    out["cms_static"] = static_pick

    for ds in ("section", "vd_static"):
        pick, per = [], Counter()
        other_names: Counter = Counter()
        for r in records_by_ds.get(ds, []):
            hw = highway_of(r)
            if not hw:
                continue
            rid, name = str(r.get("RoadID")), str(r.get("RoadName", ""))
            mainline_name = f"國道{hw}號"
            if rid in SHARED_ROAD_IDS and name != mainline_name:
                if other_names[rid] < 1:  # 聯絡道案例各留 1 筆，供 road_of 以 RoadName 排除
                    pick.append(r)
                    other_names[rid] += 1
                continue
            if per[hw] < PER_HIGHWAY + 1:
                pick.append(r)
                per[hw] += 1
        out[ds] = pick
    return out


def wrap_sample(name: str, body: Any, records: list[dict], list_key: str | None) -> Any:
    if isinstance(body, dict) and list_key:
        sample = {k: v for k, v in body.items() if k != list_key}
        sample[list_key] = records
    else:
        sample = records
    meta = {
        "dataset": name,
        "endpoint": DATASETS[name],
        "fetched_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "note": "真實 TDX 回應截取（tools/tdx_smoke.py）；僅保留國 1／2／3／5 小樣本，不含 token 與憑證",
    }
    # 樣本一律為物件：保持 TDX 回應原形（adapter 可直接解析），中繼資料放 `_sample`（底線開頭，解析時略過）；
    # 根為陣列的回應改放 `records` 鍵（adapter／測試載入點取第一個「物件陣列」值）
    if isinstance(sample, dict):
        return {"_sample": meta, **sample}
    return {"_sample": meta, "records": sample}


# ---------- 報告 ----------

def render_readme(reports: list[DatasetReport], deviations: list[str]) -> str:
    lines = [
        "# TDX 真實樣本（T001 冒煙結果）",
        "",
        f"產生：`backend/tools/tdx_smoke.py`，{datetime.now(UTC).isoformat(timespec='seconds')}。"
        "樣本不含 token、Authorization header、client id／secret（寫檔前程式斷言）。",
        "",
        "| 資料集 | 端點 | HTTP | 根層鍵 | 清單鍵 | 筆數 | 根層 UpdateTime | 每筆 UpdateTime |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for r in reports:
        lines.append(
            f"| {r.name} | `{r.path}` | {r.status if r.status is not None else r.error} | "
            f"{', '.join(r.root_keys) or r.root_type} | {r.list_key or '—'} | {r.count} | "
            f"{'有' if r.root_update_time else '無'} | {'有' if r.record_update_time else '無'} |"
        )
    lines += ["", "## 欄位檢查（research R-2 預期）", ""]
    for r in reports:
        lines.append(f"- **{r.name}**：" + "；".join(f"`{k}` {v}" for k, v in r.field_check.items()))
        if r.messages_shape:
            lines.append(f"  - `Messages` 結構：{r.messages_shape}")
        if r.road_names:
            pairs = "；".join(f"{k}: {', '.join(v)}" for k, v in r.road_names.items())
            lines.append(f"  - 共用 RoadID 的 RoadName：{pairs}")
    live = next((r for r in reports if r.name == "cms_live"), None)
    if live:
        if live.root_update_time:
            how = "根層 `UpdateTime`"
        elif live.record_update_time:
            how = "各筆 `UpdateTime` 最大值"
        else:
            how = "未定（兩者皆無）"
        lines += ["", f"**資料時間取法定案**：{how}（research R-2 風險 4）。"]
    lines += ["", "## 待回寫 research R-2", ""]
    lines += [f"- {d}" for d in deviations] or ["- （無：與 R-2 預期一致）"]
    return "\n".join(lines) + "\n"


def deviations_of(reports: list[DatasetReport]) -> list[str]:
    out = []
    for r in reports:
        if r.status != 200:
            out.append(f"{r.name} 端點 `{r.path}` 非 200（{r.status if r.status is not None else r.error}）")
        for f, v in r.field_check.items():
            if v != "ok":
                out.append(f"{r.name} 欄位 `{f}`：{v}")
        if r.name == "cms_live" and r.messages_shape and not r.messages_shape.startswith("list["):
            out.append(f"cms_live `Messages` 結構為 {r.messages_shape}（R-2 預期為訊息清單）")
        if r.name == "cms_live" and r.status == 200 and not r.root_update_time:
            out.append("cms_live 根層無 `UpdateTime`，改取各筆最大值（R-2 風險 4）")
    return out


def print_report(rep: DatasetReport) -> None:
    print(f"\n== {rep.name}  {rep.path}")
    print(f"  HTTP: {rep.status if rep.status is not None else rep.error}")
    if rep.status != 200:
        return
    print(f"  根層: {rep.root_type} keys={rep.root_keys}  清單鍵={rep.list_key}  筆數={rep.count}")
    print(f"  根層 UpdateTime={rep.root_update_time}  每筆 UpdateTime={'有' if rep.record_update_time else '無'}")
    for f, v in rep.field_check.items():
        print(f"  欄位 {f}: {v}")
    if rep.messages_shape:
        print(f"  Messages 結構: {rep.messages_shape}")
    for rid, names in rep.road_names.items():
        print(f"  RoadID {rid} RoadName: {', '.join(names)}")
    print(f"  所有欄位: {', '.join(rep.record_keys)}")


# ---------- 主程式 ----------

def run(write: bool) -> int:
    client_id, client_secret = read_credentials()
    base_url = os.environ.get("TDX_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    auth_url = os.environ.get("TDX_AUTH_URL", DEFAULT_AUTH_URL)
    timeout = float(os.environ.get("TDX_HTTP_TIMEOUT_SEC", "10"))

    with httpx.Client(timeout=timeout, headers={"Accept-Encoding": "gzip"}) as client:
        token = fetch_token(client, auth_url, client_id, client_secret)
        print("已取得 access token（不輸出內容）")
        reports: list[DatasetReport] = []
        bodies: dict[str, tuple[Any, str | None]] = {}
        records: dict[str, list[dict]] = {}
        for name, path in DATASETS.items():
            try:
                resp = client.get(base_url + path, headers={"Authorization": f"Bearer {token}"})
            except httpx.HTTPError as exc:
                rep = DatasetReport(name=name, path=path, error=type(exc).__name__)
                reports.append(rep)
                print_report(rep)
                continue
            if resp.status_code != 200:
                rep = DatasetReport(name=name, path=path, status=resp.status_code)
            else:
                try:
                    body = resp.json()
                except ValueError:
                    rep = DatasetReport(name=name, path=path, status=resp.status_code, error="NonJSONResponse")
                    reports.append(rep)
                    print_report(rep)
                    continue
                rep, recs = analyze(name, path, resp.status_code, body)
                bodies[name] = (body, rep.list_key)
                records[name] = recs
            reports.append(rep)
            print_report(rep)

    secrets = [client_id, client_secret, token]
    deviations = deviations_of(reports)
    print("\n== 待回寫 research R-2")
    for d in deviations or ["（無）"]:
        print(f"  - {d}")

    if write:
        SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
        picked = pick_samples(records)
        files: dict[Path, str] = {}
        for name, (body, list_key) in bodies.items():
            sample = wrap_sample(name, body, picked.get(name, []), list_key)
            text = json.dumps(sample, ensure_ascii=False, indent=2) + "\n"
            files[SAMPLES_DIR / f"{name}.json"] = text
        files[SAMPLES_DIR / "README.md"] = render_readme(reports, deviations)
        for text in files.values():
            assert_no_secrets(text, secrets)
        for p, text in files.items():
            p.write_text(text, encoding="utf-8")
            print(f"寫入 {p.relative_to(SAMPLES_DIR.parents[2])}")
    return 0 if all(r.status == 200 for r in reports) else 1


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="TDX Freeway 四資料集冒煙與樣本截取（T001）")
    ap.add_argument("--no-write", action="store_true", help="只輸出報告，不寫樣本與 README")
    args = ap.parse_args(argv)
    try:
        return run(write=not args.no_write)
    except SmokeError as exc:
        print(f"錯誤：{exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
