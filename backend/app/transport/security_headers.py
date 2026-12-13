"""安全標頭（§FE-2、research R-10）：由 app 單一負責，所有回應皆加。不掛 CORS（同源）。"""

from __future__ import annotations

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

BASE_CSP = "default-src 'self'{extra}; frame-ancestors 'none'; base-uri 'self'; object-src 'none'"


def build_csp(extra_sources: str = "") -> str:
    extra = " ".join(extra_sources.split())
    return BASE_CSP.format(extra=f" {extra}" if extra else "")


def security_headers(csp_extra_sources: str = "") -> dict[str, str]:
    return {
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": build_csp(csp_extra_sources),
        "Referrer-Policy": "same-origin",
        "Permissions-Policy": "geolocation=(self)",
    }


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp, csp_extra_sources: str = "") -> None:
        self.app = app
        self.headers = security_headers(csp_extra_sources)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for k, v in self.headers.items():
                    headers[k] = v
            await send(message)

        await self.app(scope, receive, send_with_headers)
