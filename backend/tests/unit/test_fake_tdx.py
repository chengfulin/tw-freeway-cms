"""T031：FakeTdxTransport 產生的 TDX 形狀回應（research R-11）。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.domain.places import load_places
from app.domain.polylines import load_polylines
from app.infrastructure.fake_tdx import FIXTURE_DATA_TIME, FakeTdxTransport, mile, parse_label
from app.infrastructure.tdx_adapters import parse_cms_live, parse_cms_static, parse_sections, parse_vds

REPO = Path(__file__).resolve().parents[3]
LEGACY_GEOMETRY = REPO / "frontend" / "tests" / "unit" / "fixtures" / "legacy_geometry_expected.json"
V3 = REPO / "fixtures" / "prototype-v3"  # 003 T084：預設改 v7 後，本檔期望值仍綁 v3，建構時顯式傳入
HW = json.loads((V3 / "hw.json").read_text(encoding="utf-8"))["data"]


@pytest.fixture(scope="module")
def fake() -> FakeTdxTransport:
    return FakeTdxTransport(V3)


def test_label_and_mile_helpers() -> None:
    assert parse_label("北向 108.5K") == (False, "N", 108.5)
    assert parse_label("高架南向 28.0K") == (True, "S", 28.0)
    assert (mile(110.4), mile(10.5), mile(0), mile(374.3)) == ("110K+400", "10K+500", "0K+000", "374K+300")
    with pytest.raises(ValueError):
        parse_label("某處")


async def test_sections_reproduce_hw_interchanges(fake) -> None:
    places = load_places(parse_sections(await fake.fetch("section")))
    for road, info in HW.items():
        assert places[road] == {n: float(k) for n, k in info["ic"]}


async def test_geometry_matches_frontend_legacy_lines(fake) -> None:
    """合成折線與 legacy_geometry_expected.json 的 lines 相同，前端情境座標可直接沿用。"""
    boards = parse_cms_static(await fake.fetch("cms_static"))
    lines = load_polylines(parse_vds(await fake.fetch("vd_static")), boards.values())
    expected = json.loads(LEGACY_GEOMETRY.read_text(encoding="utf-8"))["lines"]
    got = {(ln.highway, ln.elevated, ln.direction): ln.points for ln in lines}
    assert len(got) == len(expected)
    for e in expected:
        pts = got[(e["road"], e["elevated"], e["dir"])]
        assert len(pts) == len(e["pts"])
        for p, q in zip(pts, e["pts"], strict=True):
            assert p == pytest.approx(tuple(q), abs=1e-9)


async def test_live_has_fixture_time_and_no_late_event_by_default(fake) -> None:
    boards = parse_cms_static(await fake.fetch("cms_static"))
    live = parse_cms_live(await fake.fetch("cms_live"), boards)
    assert live.data_time is not None and live.data_time.isoformat() == FIXTURE_DATA_TIME
    texts = [r.text for r in live.records]
    assert "國3南向32.3-33.6K壅塞 車速20以下" not in texts  # N1（late）預設不出
    late = FakeTdxTransport(V3, include_late=True)
    live2 = parse_cms_live(await late.fetch("cms_live"), parse_cms_static(await late.fetch("cms_static")))
    assert "國3南向32.3-33.6K壅塞 車速20以下" in [r.text for r in live2.records]


async def test_scenario_boards_injected_per_request_only(fake) -> None:
    boards = parse_cms_static(await fake.fetch("cms_static"))
    base = [r.text for r in parse_cms_live(await fake.fetch("cms_live"), boards).records]
    b = [r.text for r in parse_cms_live(await fake.fetch("cms_live", "B"), boards).records]
    assert "注意車距 減速慢行" not in base and "注意側風 減速慢行" not in base
    assert {"注意車距 減速慢行", "注意側風 減速慢行"} <= set(b)
    # 不留狀態：情境請求後再取無情境，結果不變；未知情境視同未帶
    assert [r.text for r in parse_cms_live(await fake.fetch("cms_live"), boards).records] == base
    assert [r.text for r in parse_cms_live(await fake.fetch("cms_live", "Z"), boards).records] == base


async def test_fetch_returns_independent_copies(fake) -> None:
    body = await fake.fetch("cms_static")
    body["CMSs"].clear()
    assert (await fake.fetch("cms_static"))["CMSs"]
    with pytest.raises(ValueError):
        await fake.fetch("unknown")
