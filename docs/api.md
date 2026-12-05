# API

Interactive schema: `GET /docs` (Swagger UI) and `GET /openapi.json` on a running server. This page covers the rules the schema does not show.

## Conventions

- All routes are under `/api`, except `/ws`, `/healthz`, `/readyz`, `/`.
- Auth is a `jwt` HttpOnly cookie. Mutating routes also check the `Origin`/`Referer` header against `FRONTEND_URL` (CSRF).
- Errors are `{"detail": ...}` from FastAPI, or `{"error": "...", "code": "..."}` from handlers that produce domain errors.
- List endpoints return `{"items": [...], "total": N, "limit": L, "offset": O}`; `limit` is clamped to 1..100.

## Health

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | Liveness string |
| GET | `/healthz` | Process is up; no dependencies |
| GET | `/readyz` | DB, storage, LLM; 503 with `services` map when any is down |

## Auth — `/api/auth`

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/login` | Sets `jwt` and `refresh_token` cookies |
| POST | `/register` | CSRF checked; sends verification email |
| POST | `/email-verification` | Consumes the emailed token |
| POST | `/resend-verification` | CSRF checked |
| POST | `/password-reset/request` | CSRF checked |
| POST | `/password-reset/confirm` | CSRF checked |
| GET | `/google` | Redirects to Google |
| GET | `/google/callback` | Exchanges code, sets cookies, redirects to frontend |
| POST | `/refresh` | Rotates `refresh_token`, reissues `jwt` |
| POST | `/logout` | Revokes refresh token, clears cookies |

## Datasets — `/api/dataset`

| Method | Path | Role |
| --- | --- | --- |
| POST | `` | member |
| GET | `` | viewer |
| GET | `/{dataset_id}` | viewer |
| PATCH | `/{dataset_id}/scorer-weights` | member |
| DELETE | `/{dataset_id}` | member (soft delete) |
| GET | `/{dataset_id}/download` | member (signed URL, 1h) |

Upload is `multipart/form-data` with `file` and optional `name`; the CSV is validated before any write. Rate limited by `RATE_LIMIT_DATASETS_PER_MIN`.

## Runs — `/api/runs`

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/` | Validates the dataset, then enqueues; `202`-style body `{run_id, status}` |
| GET | `/` | Paginated, `search`, `status`, sort |
| GET | `/usage` | Token/cost totals for the caller |
| GET | `/compare` | Diff two runs (`a`, `b` ids) |
| GET | `/{run_id}` | Detail; `limit`/`offset` for results (1..500), `results_total` |
| GET | `/{run_id}/export` | CSV export |
| GET | `/{run_id}/cost` | Cost breakdown |
| DELETE | `/{run_id}` | Soft delete |

`POST /` returns `status: "Queued"` when Redis accepted the job and `"Pending"` when it fell back to in-process execution. Rate limited by `RATE_LIMIT_RUNS_PER_MIN`; at most `MAX_CONCURRENT_RUNS` runs per user at a time (`429` otherwise).

## Prompts — `/api/prompts`

| Method | Path |
| --- | --- |
| GET | `` |
| POST | `` |
| GET | `/{registry_id}` |
| PATCH | `/{registry_id}` |
| DELETE | `/{registry_id}` |
| POST | `/{registry_id}/versions` |
| POST | `/{registry_id}/versions/{version_id}/activate` |
| DELETE | `/{registry_id}/versions/{version_id}` |
| GET | `/{registry_id}/compare` |

## Models and provider credentials

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/models` | Cost table used by runners |
| POST | `/api/models/sync` | Refreshes it from `scripts/seed_model_costs.py` |
| GET | `/api/provider-credentials` | Never returns the key itself |
| POST | `/api/provider-credentials` | Stores an encrypted key for the caller |
| DELETE | `/api/provider-credentials/{id}` | |

## Users — `/api/user`

| Method | Path | Role |
| --- | --- | --- |
| GET | `/jwt` | any authenticated user |
| PATCH | `/{user_id}/role` | admin |
| GET | `/{user_id}` | admin |
| DELETE | `/{user_id}` | admin; cannot delete yourself |

## WebSocket — `/ws`

Connect with the `jwt` cookie. The server pushes `{"run_id": N, "status": ..., "progress": ...}` frames. One connection per user; a second replaces the first.

## Load test

```bash
cd backend
python scripts/load_test.py --email you@example.com --password secret
```

50 concurrent `GET /api/runs/?limit=20`, prints p50/p95/max, exits non-zero when p95 ≥ 2s. Needs a live server and is not part of CI.
