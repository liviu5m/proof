# 0006 — Redis list + worker instead of Celery/RQ

**Context.** Runs were started with `asyncio.create_task` inside the API process: a restart killed in-flight runs, and work competed with request handling. Redis was already a dependency for rate limits.

**Decision.** A job queue built on plain Redis lists. `enqueue` LPUSHes a small payload (`run_id`, `user_id`, the two Ollama base URLs) onto `proof:runs:queued`; a worker `BRPOPLPUSH`es it into `proof:runs:processing`, executes it, then `LREM`s the entry. On startup the worker requeues whatever is left in `processing` and marks still-`Running` rows failed. Payload carries only ids and settings — dataset rows are reloaded from storage in the worker.

**Consequences.** At-least-once delivery: a crashed job re-runs, which is safe because the executor deletes prior results for the run id before writing. No Celery, no broker-specific result backend, no extra dependency — the payload is JSON and the API is four coroutines. Costs: no retry counters or dead-letter queue (a poison job can loop), no priority queues, no scheduled tasks, and `BRPOPLPUSH` is deprecated in Redis 6.2+ in favour of `LMOVE`. When Redis is absent the API falls back to in-process execution so local development and tests work without it.
