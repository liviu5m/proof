# Proof

Self-hosted LLM evaluation and regression testing. Define a CSV dataset, run it against a model, grade the answers with rules plus an LLM judge, and compare runs against each other to catch regressions before they reach production.

- **Backend:** FastAPI, SQLModel, Typer CLI, Python 3.11+
- **Data:** PostgreSQL (Supabase) for tables, Supabase Storage for CSV files
- **Queue:** Redis list + separate worker process
- **Frontend:** Next.js App Router, Tailwind, shadcn/ui

## Quickstart

```bash
cd backend
cp .env.example .env      # fill in DATABASE_URL, SECRET_KEY, GEMINI_API_KEY
uv sync
python -m src.run          # http://127.0.0.1:8000

cd ../frontend
npm install
npm run dev                # http://localhost:3000
```

A worker is required for runs to execute. Start one in a second terminal:

```bash
cd backend
python -m src.worker
```

Without Redis the API still accepts runs and executes them in-process; with Redis it enqueues them and any number of workers can consume the queue.

## First dataset

```bash
proof dataset create --csv questions.csv --name my-first-dataset
proof run --dataset 1 --model gemini-3.5-flash-lite
proof show 1
```

## Docs

| Doc | Contents |
| --- | --- |
| [api.md](api.md) | Every endpoint, auth rules, pagination, errors |
| [datasets.md](datasets.md) | CSV format and per-row validation columns |
| [auth.md](auth.md) | Login, Google OAuth, cookies, roles |
| [providers.md](providers.md) | Gemini / OpenAI / Anthropic / Ollama setup |
| [security.md](security.md) | Self-audit: SQLi, XSS, IDOR, CSRF, SSRF, uploads |
| [../ARCHITECTURE.md](../ARCHITECTURE.md) | Request → queue → worker → runner → judge flow |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Dev setup, checks, commit rules |
| [../SECURITY.md](../SECURITY.md) | Reporting a vulnerability |
| [../DECISIONS/](../DECISIONS/) | Architecture decision records |
