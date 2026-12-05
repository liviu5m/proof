"""Run queue consumer: python -m src.worker"""

import asyncio
import logging
import signal

from src.executor import execute_run, mark_stale_runs_failed
from src.job_queue import ack, claim, recover
from src.logs import setup as setup_logging

logger = logging.getLogger("proof.worker")


async def main() -> None:
    setup_logging()
    # requeue orphans; the sweep below fails what no job will pick up again
    await recover()
    stale = await asyncio.to_thread(mark_stale_runs_failed)
    if stale:
        logger.warning("marked %d stale run(s) failed", stale)
    logger.info("worker ready")

    # a rollout sends SIGTERM: finish the claimed job, then exit
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)

    while not stop.is_set():
        job = await claim()
        if job is None:
            await asyncio.sleep(2)
            continue
        payload, raw = job
        logger.info("run %s claimed", payload["run_id"])
        try:
            await execute_run(
                payload["run_id"],
                payload.get("ollama_base_url"),
                payload.get("ollama_base_url_judge"),
                payload.get("user_id"),
            )
        finally:
            await ack(raw)


if __name__ == "__main__":
    asyncio.run(main())
