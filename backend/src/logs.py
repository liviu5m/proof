"""Structured JSON logs with request and run correlation ids.

Every log line carries `request_id` (set per HTTP request) and `run_id` (set
while an evaluation runs), so one run can be followed across routes, runner and
judge. Loggers under `proof.*` emit JSON to stdout; uvicorn keeps its own format.
"""

import contextvars
import json
import logging
import sys

request_id: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "request_id", default=None
)
run_id: contextvars.ContextVar[int | None] = contextvars.ContextVar(
    "run_id", default=None
)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
            "request_id": request_id.get(),
            "run_id": run_id.get(),
        }
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload)


def setup() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("proof")
    logger.handlers = [handler]
    logger.setLevel(logging.INFO)
    logger.propagate = False
