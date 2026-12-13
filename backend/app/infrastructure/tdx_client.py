"""TDX HTTP 客戶端（research R-2）：OIDC client credentials token 快取＋四個 Freeway 資料集取數。

- 逾時取自 TDX_HTTP_TIMEOUT_SEC。
- token 依 expires_in 提前 300 秒更新；資料請求回 401 時清掉 token、重取一次再請求一次。
- 429／5xx／逾時／網路錯誤：單次失敗即拋 TdxError（不重試風暴；由 CachedDataset 沿用舊快取與退避）。
- 例外訊息只含資料集名、HTTP 狀態與原因代碼，不含 token、client id／secret、Authorization。
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
from typing import Any, Protocol

import httpx
from pydantic import SecretStr

from app.infrastructure.clock import Clock

DATASETS: dict[str, str] = {
    "cms_static": "/v2/Road/Traffic/CMS/Freeway",
    "cms_live": "/v2/Road/Traffic/Live/CMS/Freeway",
    "section": "/v2/Road/Traffic/Section/Freeway",
    "vd_static": "/v2/Road/Traffic/VD/Freeway",
}
TOKEN_REFRESH_MARGIN_SEC = 300


class TdxError(Exception):
    """TDX 取數失敗。reason：http／timeout／network／invalid_json／token。"""

    def __init__(self, dataset: str, status: int | None, reason: str) -> None:
        self.dataset = dataset
        self.status = status
        self.reason = reason
        super().__init__(f"TDX {dataset} 取數失敗（{reason}{'' if status is None else f', HTTP {status}'}）")


class TdxTransport(Protocol):
    """取得 TDX 資料集原始 JSON。scenario 只對 FakeTdxTransport 有意義（真實 TDX 忽略）。"""

    async def fetch(self, dataset: str, scenario: str | None = None) -> Any: ...

    async def aclose(self) -> None: ...


class TdxClient:
    def __init__(self, *, base_url: str, auth_url: str, client_id: SecretStr, client_secret: SecretStr,
                 timeout_sec: float, clock: Clock, http: httpx.AsyncClient | None = None) -> None:
        self._base_url = base_url.rstrip("/")
        self._auth_url = auth_url
        self._client_id = client_id
        self._client_secret = client_secret
        self._clock = clock
        self._http = http or httpx.AsyncClient(timeout=httpx.Timeout(timeout_sec))
        self._timeout = httpx.Timeout(timeout_sec)
        self._token: str | None = None
        self._token_expires: datetime | None = None
        self._token_lock = asyncio.Lock()

    async def aclose(self) -> None:
        await self._http.aclose()

    # ---------- token ----------

    def _token_valid(self) -> bool:
        return self._token is not None and self._token_expires is not None and self._clock.now() < self._token_expires

    async def _get_token(self) -> str:
        if self._token_valid():
            return self._token  # type: ignore[return-value]
        async with self._token_lock:
            if self._token_valid():
                return self._token  # type: ignore[return-value]
            try:
                resp = await self._http.post(
                    self._auth_url,
                    data={
                        "grant_type": "client_credentials",
                        "client_id": self._client_id.get_secret_value(),
                        "client_secret": self._client_secret.get_secret_value(),
                    },
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                    timeout=self._timeout,
                )
            except httpx.TimeoutException:
                raise TdxError("token", None, "timeout") from None
            except httpx.HTTPError:
                raise TdxError("token", None, "network") from None
            if resp.status_code != 200:
                raise TdxError("token", resp.status_code, "http")
            try:
                body = resp.json()
                token = str(body["access_token"])
                expires_in = float(body.get("expires_in", 0))
            except (ValueError, KeyError, TypeError):
                raise TdxError("token", resp.status_code, "invalid_json") from None
            self._token = token
            self._token_expires = self._clock.now() + timedelta(seconds=max(0.0, expires_in - TOKEN_REFRESH_MARGIN_SEC))
            return token

    def _drop_token(self) -> None:
        self._token = None
        self._token_expires = None

    # ---------- 資料 ----------

    async def _request(self, dataset: str, token: str) -> httpx.Response:
        try:
            return await self._http.get(
                self._base_url + DATASETS[dataset],
                params={"$format": "JSON"},
                headers={"Authorization": f"Bearer {token}", "Accept-Encoding": "gzip"},
                timeout=self._timeout,
            )
        except httpx.TimeoutException:
            raise TdxError(dataset, None, "timeout") from None
        except httpx.HTTPError:
            raise TdxError(dataset, None, "network") from None

    async def fetch(self, dataset: str, scenario: str | None = None) -> Any:  # noqa: ARG002 — 真實 TDX 無情境
        if dataset not in DATASETS:
            raise ValueError(f"未知資料集：{dataset}")
        resp = await self._request(dataset, await self._get_token())
        if resp.status_code == 401:  # token 失效：重取一次
            self._drop_token()
            resp = await self._request(dataset, await self._get_token())
        if resp.status_code != 200:
            raise TdxError(dataset, resp.status_code, "http")
        try:
            return resp.json()
        except ValueError:
            raise TdxError(dataset, resp.status_code, "invalid_json") from None
