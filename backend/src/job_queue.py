"""Redis run queue. At-least-once: a job stays in PROCESSING until acked."""

import json
import logging

from src.rate_limit import _get_redis

QUEUED = "proof:runs:queued"
PROCESSING = "proof:runs:processing"
logger = logging.getLogger("proof.queue")


async def enqueue(job: dict) -> bool:
    """Push a job. Returns False when Redis is absent, so callers can fall back."""
    r = _get_redis()
    if r is None:
        return False
    await r.lpush(QUEUED, json.dumps(job))
    return True


async def claim(timeout: int = 5) -> tuple[dict, str] | None:
    """Take one job and park it in PROCESSING until ack/requeue."""
    r = _get_redis()
    if r is None:
        return None
    raw = await r.brpoplpush(QUEUED, PROCESSING, timeout)
    if raw is None:
        return None
    return json.loads(raw), raw


async def ack(raw: str) -> None:
    r = _get_redis()
    if r is not None:
        await r.lrem(PROCESSING, 1, raw)


async def recover() -> int:
    """Requeue jobs a dead worker left in PROCESSING. Call once at startup."""
    r = _get_redis()
    if r is None:
        return 0
    moved = 0
    while await r.rpoplpush(PROCESSING, QUEUED) is not None:
        moved += 1
    if moved:
        logger.warning("requeued %d orphaned run(s)", moved)
    return moved
