# Contributing

## Setup

Backend:

```bash
cd backend
cp .env.example .env
uv sync                     # or: pip install -r requirements.txt
python -m src.run           # API on :8000
python -m src.worker        # optional: queue consumer, needs Redis
```

Frontend:

```bash
cd frontend
npm install
npm run dev                 # :3000
```

Minimum `.env` for the backend: `DATABASE_URL`, `SECRET_KEY`, `GEMINI_API_KEY`. Everything else has a default.

## Checks

Run these before opening a PR; CI runs the same list.

```bash
cd backend
python -m ruff check src/ tests/
python -m ruff format --check src/ tests/
python -m bandit -r src/ -lll
python -m mypy src/
python -m pytest tests/ --cov=src --cov-fail-under=80
```

```bash
cd frontend
npx tsc --noEmit
npm run lint
npx vitest run --coverage
npm run build
```

Fast loop while working:

```bash
cd backend && python -m pytest tests/test_run_background.py -q --no-cov
cd frontend && npm test -- --run src/tests/runs.test.tsx
```

## Rules

- **Coverage gate is 80% in CI.** Local `pytest` defaults to a lower bar; CI is the real one.
- **No new dependency for a few lines.** Standard library or something already installed.
- **Provider code goes behind `src/llm/base.py`.** A new backend is a class plus one entry in `PROVIDERS`.
- **Never call `supabase.storage` from a route.** Use `get_storage()`.
- **Never execute a run from a request handler.** Enqueue it; the worker owns execution.
- **Every new route needs a test** for its auth and ownership failure modes, not only the happy path.
- **Soft delete, don't hard delete** — users, datasets and runs all carry `deleted_at`.
- Keep the diff scoped. Reformatting unrelated files makes review harder.

## Commits and PRs

Imperative subject line, one concern per commit, body explains *why*. PRs need CI green. `main` is the only long-lived branch.

Schema changes go through Alembic in `backend/alembic/`; add a migration rather than relying on `create_all`, which skips existing tables.
