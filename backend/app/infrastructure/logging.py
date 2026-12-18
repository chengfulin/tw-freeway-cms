"""結構化 log（§TR-4、FR-056）：單行 JSON 到 stdout，遮罩 token／secret／Authorization。

呼叫端以 `logger.warning("…", extra={"fields": {...}})` 附加欄位；欄位與訊息輸出前一律經遮罩。
遮罩是最後防線：程式本身不得把憑證或 token 放進 log。

uvicorn 的存取日誌（uvicorn.access）會印出含查詢字串的完整網址與來源 IP，由 configure_logging 停用（008 FR-017）；
每請求一行的 JSON request log（app.transport.request_log，不含 query）取代它。uvicorn.error 的啟動、關閉與例外訊息不動。
"""

from __future__ import annotations

import json
import logging
import re
import sys
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import IO, Any

REDACTED = "[REDACTED]"
_PATTERNS = (
    re.compile(r"(?i)bearer\s+[A-Za-z0-9._~+/=-]+"),
    re.compile(r"(?i)(access_token|client_secret|client_id)([\"']?\s*[:=]\s*[\"']?)[^\s\"'&,}]+"),
    re.compile(r"(?i)authorization"),
)
_HANDLER_MARK = "_freeway_json_handler"


class Redactor:
    def __init__(self, secrets: Iterable[str] = ()) -> None:
        self._secrets = sorted({s for s in secrets if s}, key=len, reverse=True)

    def __call__(self, text: str) -> str:
        for s in self._secrets:
            text = text.replace(s, REDACTED)
        for p in _PATTERNS:
            text = p.sub(REDACTED, text)
        return text


class JsonFormatter(logging.Formatter):
    def __init__(self, redactor: Redactor) -> None:
        super().__init__()
        self._redact = redactor

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "severity": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        fields = getattr(record, "fields", None)
        if isinstance(fields, dict):
            payload.update(fields)
        if record.exc_info and record.exc_info[0] is not None:
            payload["exception"] = record.exc_info[0].__name__  # 只記型別，不記訊息與 traceback 內容
        line = json.dumps(payload, ensure_ascii=False, default=str)
        return self._redact(line)


def configure_logging(level: str = "INFO", secrets: Iterable[str] = (),
                      stream: IO[str] | None = None) -> logging.Handler:
    """在 root logger 掛上 JSON handler（取代先前由本函式掛上的那一個）並停用 uvicorn.access，回傳 handler。

    uvicorn 在載入 app 之前就設定好自己的 logger；本函式在 create_app 時才執行，停用因此發生在 uvicorn 設定之後，
    Dockerfile、compose、README 與 Playwright 的各種啟動方式都不必另加 --no-access-log。"""
    root = logging.getLogger()
    for h in list(root.handlers):
        if getattr(h, _HANDLER_MARK, False):
            root.removeHandler(h)
    handler = logging.StreamHandler(stream or sys.stdout)
    handler.setFormatter(JsonFormatter(Redactor(secrets)))
    setattr(handler, _HANDLER_MARK, True)
    root.addHandler(handler)
    root.setLevel(level.upper())
    # httpx／httpcore 的 debug log 可能含標頭，固定在 WARNING
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").disabled = True
    return handler
