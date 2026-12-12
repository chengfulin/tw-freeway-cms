"""Setup 冒煙：確認套件可匯入、pytest-asyncio 為 auto 模式（T004）。"""
import importlib


def test_app_packages_importable():
    for name in ("app", "app.transport", "app.application", "app.domain", "app.infrastructure"):
        importlib.import_module(name)


async def test_asyncio_auto_mode():
    assert True
