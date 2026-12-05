# Architecture

## Flow

```
POST /api/runs
  → validate dataset CSV (headers, rows, ownership)
  → insert runs row (status Pending)
  → enqueue {run_id, user_id, ollama urls} to Redis   [or spawn() when Redis is absent]
        │
        ▼
   worker (python -m src.worker)
     claim: BRPOPLPUSH proof:runs:queued → proof:runs:processing
     execute_run(run_id, ...)
       → reload run + dataset rows from storage
       → run_tests(...)        # N concurrent LLM calls, progress over WebSocket
       → judge_questions(...)  # rule scorers blended with LLM judge
       → delete old results, write results + token_usage, status Completed
     ack: LREM from processing
```

`GET /api/runs/{id}` reads whatever the worker wrote; the WebSocket pushes progress frames during the run.

## Components

| Module | Responsibility |
| --- | --- |
| `src/routes/*` | HTTP surface, validation, auth, pagination |
| `src/job_queue.py` | Redis lists: `enqueue`, `claim`, `ack`, `recover` |
| `src/worker.py` | Consumer loop; startup recover + stale sweep |
| `src/executor.py` | One run end to end; the only place runs are executed |
| `src/runner.py` | Per-question LLM calls, retries, progress reporting |
| `src/judge.py` | Rule scorers + LLM judge, weighted blend |
| `src/storage.py` | Storage seam (`upload`, `download`, `signed_url`, `health`) |
| `src/rate_limit.py` | Redis rate limits and the per-user concurrent-run slot |
| `src/llm/*` | Provider abstraction (Google, OpenAI, Anthropic, Ollama) |

## Guarantees

- **At-least-once execution.** A job sits in `processing` until it succeeds, so a crash mid-run re-runs it. `execute_run` deletes prior results for the run id before inserting, which makes the retry idempotent.
- **Restart recovery.** On start the worker requeues everything left in `processing`, then fails any run still marked `Running` that no job will pick up again.
- **Bounded concurrency.** `MAX_CONCURRENT_RUNS` slots per user in Redis, released by the executor in a `finally` — including when the run row was deleted while queued.
- **No blocking I/O on the event loop.** Storage SDK calls run in `asyncio.to_thread`; the OAuth callback uses `httpx.AsyncClient`.

## Data model

`users` → `datasets` → `runs` → `results`, plus `token_usage` per run, `prompt_registry`/`prompt_versions` for prompt versioning, `provider_credentials` for per-user keys, and `model_catalog` for pricing.

Soft deletes (`deleted_at`) on users, datasets and runs; every read filters them.

## Scaling notes

- Workers scale horizontally: the Redis list is the only coordination point.
- The API is stateless apart from the WebSocket map, which is per-process — several API instances need sticky sessions or a pub/sub fan-out for progress frames.
- Runs are read from the DB on every list request with offset pagination; indexes on `runs.created_at`, `runs.dataset_id`, `results.run_id`, `token_usage.run_id`, `datasets.user_id` keep that flat. They must exist on the live database, not just in the models.
