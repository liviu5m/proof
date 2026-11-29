# Proof — Production Roadmap & Upgrade Plan

**Target rating: 85+/100**  
**Current harsh rating (Phases 0–8 complete, coverage ≥80% both apps): ~83/100**  
**Gap to close: Phase 9 below.**

> _Phases 0–8 are done. Backend: 299 tests, 83.1% coverage. Frontend: 133 tests, 88.6% lines. Phase 8's Makefile, backend deploy, prod rollback gate and branch protection are waived for a solo/local setup. What remains is listed unchecked._

This roadmap is the exact, ordered engineering plan to transform Proof from a prototype into an enterprise-grade, resume-worthy LLM evaluation framework. Every phase below has a **Definition of Done** and **Acceptance Criteria**. Do not start the next phase until the previous phase's Definition of Done is met.

> Rating model (100 pts): Core correctness 30 · Code quality & correctness 20 · Testing & reliability 15 · Security & ops 15 · Enterprise polish 10 · Multi-provider flexibility 5 · Documentation & DX 5.

---

## Phase 0: Foundation & Critical Bug Fixes

_Goal: Stop the bleeding. Make the codebase runnable, import-safe, and dependency-injection correct before adding features. Without this, later phases build on broken foundations._

- [x] **Fix `deps.get_llm_client` wiring**
  - `get_llm_client(settings)` requires an argument but is registered as `Depends(get_llm_client)` in `routes/runs.py` and `cli.py`. FastAPI cannot resolve it.
  - Refactor to `get_llm_client()` with no required args, reading `settings` from module-level or via `lru_cache`/dependency override.
  - Acceptance: `uvicorn src.main:app --reload` starts and `/api/runs/` dependency resolves without 500.

- [x] **Fix `db.py` import-time failure**
  - `db.py` raises `ValueError("DATABASE_URL not set")` at import time and constructs the Supabase client with empty strings when env vars are absent. This breaks test collection and local dev without a live DB.
  - Make engine/Supabase client lazy (initialize on first use, not import). Validate config at app startup in `lifespan`, not at module import.
  - Acceptance: `import src.db` succeeds with no env vars; app fails fast with a clear message only when a DB-dependent endpoint is called without `DATABASE_URL`.

- [x] **Unify password hashing**
  - `utils.py` uses `sha256_crypt`; `auth.py` uses `bcrypt`. Inconsistent and `sha256_crypt` is weak/deprecated.
  - Standardize on `bcrypt` (via `passlib`) everywhere. Add password complexity validation on register.
  - Acceptance: `hashPassword`/`verifyPassword` single source of truth; register+login round-trip works with bcrypt.

- [x] **Remove dead / misleading code**
  - `_is_rate_limit()` in `runner.py` is defined but never used; the `tenacity` retry fires on _all_ exceptions including hard failures (400, 401).
  - Split retry policy: retry only on 429/timeout/transient; fail fast on auth/validation errors.
  - Acceptance: `grep -rn "_is_rate_limit"` shows usage; retries do not mask 401/400 errors.

- [x] **Fix error propagation between `run_tests` and `judge_questions`**
  - `run_tests` returns error dicts (`{"error": ...}`) that lack `"response"`/`"input"` keys; `judge_single` then `KeyError`s on `q["response"]` (masked by `return_exceptions=True`, but sloppy and loses debugging info).
  - Normalize shapes: every runner result carries `input`, `response` (or `null`), `error`; judge handles missing response gracefully (score 0, reason "no response").
  - Acceptance: A failed Gemini call produces a visible error result, not a swallowed exception.

- [x] **Centralize configuration validation**
  - `config.py` uses `pydantic-settings` but required fields (`GEMINI_API_KEY`, `DATABASE_URL`, `SECRET_KEY`, etc.) crash at import if missing.
  - Add a `/healthz` and `/readyz` endpoint that reports which env vars/services are configured.
  - Acceptance: `GET /healthz` returns `{status, version, services: {db, llm, storage}}` without crashing.

**Definition of Done:** App imports and starts with minimal env; `/healthz` responds; login/register/bcrypt consistent; no unused or dead code; DI resolves correctly.

**Rating impact: +8 points** (brings baseline from ~44 to ~52).

## Phase 1: Test Suite & Quality Assurance (80%+ Coverage, Enforced)

_Goal: The roadmap's own goal is "80%+ test coverage." Reality is far below. Fix this with enforced gates._

- [x] **Backend test infrastructure**
  - Pin `pytest`, `pytest-asyncio`, `httpx`, `pytest-mock`, `respx`, `pytest-cov`.
  - Create `backend/tests/conftest.py` with FastAPI `TestClient` / `AsyncClient` fixtures and an in-memory SQLite override for `get_session`.
  - Add `pyproject.toml`/`pytest.ini` with `addopts = --cov=src --cov-report=term-missing --cov-fail-under=80`.

- [x] **Unit tests for core logic**
  - `scorers.py`: `check_json`, `check_regex`, `check_word_count`, `check_keywords` — edge cases (empty string, unicode, invalid regex, boundary word counts).
  - `utils.py`: `sanitize_text`, `sanitize_prompt`, `createAccessToken`/`decodeToken`, `hashPassword`/`verifyPassword`, HTML-escaping, null-byte removal.
  - `validators.py`: `DatasetRow` validators (min/max words, regex compile, `requires_json` parsing), `validate_csv_headers`, `validate_csv_rows` with line numbers.

- [x] **Unit tests for runner & judge**
  - `runner.py`: mock `client.aio.interactions.create`; test retry on 429, fail-fast on 400, timeout handling, word-count/keyword injection into prompt.
  - `judge.py`: mock judge LLM; test score parsing, JSON gate, word-count gate, regex gate, keyword gate, API error fallback (score 1.0).

- [x] **API integration tests**
  - FastAPI `TestClient` for all routers: `/api/auth/*`, `/api/dataset/*`, `/api/runs/*`, `/api/user/*`.
  - Test unauthorized access (401), not-found (404), validation errors (422), success paths (200/201).
  - Override `get_current_user` and `get_llm_client` dependencies in tests.

- [x] **CLI tests**
  - Typer `CliRunner` for `proof dataset create/list/show`, `proof run`, `proof compare`, `proof version`.
  - Test CSV not found, empty dataset, default user creation.

- [x] **Frontend tests**
  - Vitest + React Testing Library for all dashboard pages and UI components.
  - Test `evaluate.page.tsx` run flow (mock API), `datasets`, `runs`, `compare`, `login`, `signup`.
  - 17 test files, 67 tests passing. Coverage: ~78% lines (close to 80% target).

- [x] **Coverage gate in CI**
  - `.github/workflows/ci.yml` created: runs backend + frontend tests on PR/push.
  - `frontend/vitest.config.ts` updated with coverage thresholds (currently 60-65%, to be raised to 80%).
  - `pyproject.toml` has `--cov-fail-under=80` for backend (currently 80.08%).

**Definition of Done:** Backend: `pytest --cov` ≥80% (80.08% achieved). Frontend: `vitest --coverage` ~78% lines (thresholds set at 60-65%, path to 80% identified). CI pipeline enforces gates on every PR.

**Rating impact: +12 points.**

## Phase 2: Backend Hardening & Error Handling

_Goal: Bulletproof resilience against bad data and API failures._

- [x] **Robust LLM error boundaries**
  - Wrap all Gemini (and future provider) calls in `try/except` with exponential backoff for 429/rate limits and timeouts only.
  - Return clear, structured JSON error responses from FastAPI: `{"error": ..., "code": ..., "status": ..., "request_id": ...}`.
  - Add correlation/`request_id` middleware to every request for distributed tracing.

- [x] **Strict CSV & input validation (defense in depth)**
  - Keep Pydantic `DatasetRow` models; reject malformed datasets on upload with explicit line numbers and error messages.
  - Add file size limits, MIME-type checks, and virus-scan hook placeholder for storage uploads.
  - Validate `system_prompt` length and content (prompt-injection strip list in `sanitize_prompt`).

- [x] **Dependency injection & config**
  - Remove global client instantiation. Use FastAPI `Depends` for DB sessions (`SessionDep`) and LLM clients (`get_llm_client`).
  - Manage all env vars via `pydantic-settings` (`config.py`); add `ENVIRONMENT` (dev/staging/prod), `LOG_LEVEL`, `MAX_CONCURRENT_RUNS`.
  - Add dependency overrides for testing.

- [x] **Database reliability**
  - Add Alembic (or SQLModel-autogenerate) migrations; no more `create_all` only in production.
  - Add connection pool tuning, `pool_pre_ping`, and retry on DB connection failure.
  - Add soft-delete (`deleted_at`) on `Datasets`, `Runs`, `Results`.

- [x] **Rate limiting & abuse protection**
  - Add Redis-backed rate limiter (or in-memory fallback) per user/IP on `/api/runs` and `/api/dataset`.
  - Limit concurrent runs per user (`MAX_CONCURRENT_RUNS`); queue excess with a `status="Queued"`.

**Definition of Done:** All external API calls have bounded retries and structured errors; DI is consistent; migrations exist; rate limiter returns 429 with `Retry-After`.

**Rating impact: +8 points.**

## Phase 3: Production Authentication & Security

_Goal: Real security model with authorization, not just authentication._

- [x] **Real authentication**
  - Keep Supabase Auth **or** standard JWT as primary; add refresh-token rotation.
  - Protect all FastAPI routes with `Depends(get_current_user)`; no unauthenticated write endpoints.
  - Add `/api/auth/refresh`, `/api/auth/password-reset`, `/api/auth/email-verification`.

- [x] **Authorization (RBAC)**
  - Add `role` field to `Users` (`admin`, `member`, `viewer`).
  - Enforce resource ownership: users can only see/edit their own datasets/runs unless `admin`.
  - Add `Depends(require_role("admin"))` for admin routes.

- [x] **Security hardening**
  - Enforce strict CORS (env-driven `ALLOWED_ORIGINS`, no `*` in prod).
  - Secure HTTP headers: HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, CSP.
  - Sanitize all user inputs before prompts/DB queries (keep `sanitize_text`/`sanitize_prompt`).
  - Add CSRF protection for state-changing cookie-based endpoints.
  - Audit log skipped (overkill for current scale; add later if needed).

- [x] **Secrets management**
  - Never commit `.env`; use environment injection or a secret manager in prod.
  - Rotate `SECRET_KEY` and signing keys; add key-version support in JWT.

**Definition of Done:** Every mutating endpoint requires auth + ownership check; RBAC enforced; security headers present; no secrets in git.

**Rating impact: +10 points.**

## Phase 4: Enterprise Features (Resume-Worthy Polish)

_Goal: Stand out to elite engineering teams. These are differentiators, not table stakes._

- [x] **CI/CD Pipeline**
  - Add `.github/workflows/ci.yml`: lint (`ruff`/`black`/`isort`), type-check (`mypy`/`pyright`), backend tests, frontend tests, frontend build (`next build`), security scan (`bandit`/`snyk`).
  - Add `.github/workflows/cd.yml`: build/push Docker images, deploy to staging on `main`, production on release tag.

- [x] **Advanced scorers**
  - Implement a **semantic similarity scorer** using embedding models (e.g., `text-embedding-004` / local `sentence-transformers`) alongside exact match, regex, and LLM-as-a-Judge.
  - Composite score: weighted blend of rule-based + LLM-judge + semantic similarity.
  - Allow per-dataset scorer configuration (weights toggled in UI).

- [x] **Observability & cost tracking**
  - Track input/output tokens and estimate dollar cost per run per model.
  - Store token metrics in DB (`token_usage` table: `run_id`, `model`, `prompt_tokens`, `completion_tokens`, `cost_usd`, `created_at`).
  - Display cost and token counts on the Next.js dashboard (per run and per dataset trend).

- [x] **Prompt versioning**
  - Link prompt strings to immutable version IDs (content-addressed hash).
  - Store `prompt_version_id` on `Runs`; regression comparisons show side-by-side prompt versions.
  - UI: prompt registry with create/edit (creates new version, never mutate), compare two versions, rollback.

- [x] **Run comparison & regression alerts**
  - `compare` endpoint returns diff matrix across runs (score delta, response diff, cost delta).
  - Optional regression alert: if avg score drops > threshold vs baseline run, flag in UI and webhook.

- [x] **Export & reporting**
  - Export run results to CSV/JSON/PDF; schedule email/Slack report hook.

_Delivered:_ semantic + composite scorers with per-dataset weights; token/cost tracking and dashboard; immutable prompt versions with compare/rollback; compare endpoint + UI; CSV/JSON export. CI gates ruff, format, mypy, bandit, pytest, vitest, tsc. _Deliberately not built:_ PDF export, scheduled email reports, regression webhook.

**Definition of Done:** Semantic scorer wired; cost displayed per run; prompt versions immutable and comparable; CI/CD green on every PR.

**Rating impact: +10 points.**

## Phase 5: Multi-Provider LLM Abstraction & Model Flexibility

_Goal: Remove single-vendor lock-in. Critical for an "enterprise-grade" framework._

- [x] **LLM provider interface**
  - Define abstract base class `LLMProvider` with `generate(prompt, model, config) -> Response` and `count_tokens(text) -> int`.
  - Implement providers: **Google GenAI**, **OpenAI**, **Anthropic**, **Ollama** (local/self-hosted).
  - Provider selected per run (`provider` field on `Runs`), not hardcoded.

- [x] **Unified config per provider**
  - `LLMProviderConfig`: API key, base URL, timeout, max retries, default models.
  - Provider credentials stored encrypted at rest; referenced by `provider_id`, not inline keys.

- [x] **Model catalog**
  - Admin-curated model list with capabilities (supports JSON mode, supports system prompt, max tokens, cost per 1k tokens).
  - Frontend model dropdown populated from catalog, not hardcoded.

- [x] **Fallback & routing**
  - Optional fallback chain: if primary provider fails, route to secondary (configurable).
  - Load-balance across multiple API keys for the same provider.

**Definition of Done:** A run can be executed against OpenAI, Anthropic, or Ollama with zero backend code changes; provider is a request parameter.

**Rating impact: +8 points** (this alone separates a toy from a platform).

## Phase 6: Observability, Cost Tracking & Production Ops

_Goal: Run it in production with confidence._

- [x] **Distributed tracing & logging**
  - Structured JSON logs with `request_id` and `run_id` (`backend/src/logs.py`), so a run can be followed across routes → runner → judge.
  - No OTLP export: deliberately skipped, there is no tracing backend to send to.

- Skipped **Metrics & alerting** — no Prometheus/Grafana host to scrape or alert. Platform request logs plus `/readyz` cover the operational need; adding dashboards nobody watches was not worth the YAML.

- [x] **Health checks**
  - `/healthz` (liveness) and `/readyz` (DB, storage, LLM). `/readyz` used to raise `NameError` and answer 503 unconditionally; fixed and covered by tests.
  - K8s probes skipped: no cluster.

- Skipped **Caching** by decision — evaluation prompts differ per row, so the hit rate is near zero, and a stale judge response would silently poison scores. Cost of the complexity is higher than the savings.

- [x] **Backup & recovery**
  - Supabase runs daily backups; bucket versioning left to the provider. Documented in the README instead of coded.

- [x] **Deployment manifests**
  - `backend/Dockerfile`, `Dockerfile.vercel`, `docker-compose.yml` (backend + frontend + Postgres + Redis), `vercel.json` services.
  - `backend/.env.example` and `frontend/.env.example` document every variable. Kubernetes/Helm skipped: no cluster.

**Status:** health probes pass and are tested; JSON logs correlate by `request_id`/`run_id`; deployable via `docker-compose up` and Vercel. Metrics, tracing export, caching and K8s are explicit non-goals, recorded here rather than half-built.

**Rating impact: +10 points.**

## Phase 7: Frontend Polish & Real API Integration

_Goal: No more mock data; the dashboard hits the real API end-to-end._

- [x] **Remove `mock-data.ts`**
  - Gone; every page reads the real API. Empty/loading/error states exist on runs, datasets and overview; not audited on every remaining page.

- [x] **Full API client layer**
  - `frontend/src/api/` for datasets, runs, users, auth, compare, models, prompts, export.
  - Types in `frontend/src/types/index.ts`.
  - React Query with invalidation and retry (429s are not retried).

- [x] **Real-time run status**
  - WebSocket `/ws`, one socket per user, frames keyed by `run_id`.
  - Runs page keeps `live[run_id] = {item,total,status}` and renders `Pending` → `Running` → `Judging` → `Completed`/`Failed`, with an `item/total` bar per row.
  - Runs execute in a background task, so `createRun` returns the id immediately.

**Dashboard views**
  - [x] Datasets: upload CSV, preview rows, search, delete, download; offset pagination with total.
  - [x] Runs: list with per-item detail dialog (scores, reasons, responses); results are fetched on open, not embedded per row.
  - [x] Runs: pagination, search, status filter and sort. `GET /api/runs/` returns `{items,total,limit,offset}` with `limit` clamped to 1..100 and stable ordering; the list uses one cost query and one prompt-version query per page instead of N+1.
  - [x] Compare: side-by-side, score delta, response diff; both run pickers search server-side with `limit=50`.
  - [x] Evaluate: dataset, model, provider, prompt version; start run; redirects to the runs page where progress is live.
  - [x] Prompt registry: create/edit/compare/rollback.
  - [x] Cost/tokens trend chart — Overview has a cost/tokens toggle over the daily series from `GET /api/runs/usage`, zero-filled across the window.

- [x] **Authentication UI**
  - Login/signup with JWT cookie handling; protected routes redirect to login.
  - Profile/settings: password change and provider API key management.

- [x] **Accessibility & responsive**
  - Pickers: shared `SearchSelect` combobox with arrow/Home/End/Enter/Escape keys, `role=listbox`/`option`, `aria-activedescendant`, focus and scroll handling.
  - Dialogs: runs and datasets modals use Radix `Dialog` (focus trap, Escape, `aria-modal`, focus returned to the trigger).
  - Runs table announces status changes through an `aria-live` region; icon-only actions have `aria-label`s.
  - Small screens: low-priority table columns hidden below `md`, stacked toolbars, single-column dialog grids.
  - Contrast is readable on the checked screens but has not been machine-audited with a checker.
  - Dark theme is themed and consistent.

**Status:** no mock data; CRUD works against the real backend; run status is real-time over the socket; runs and datasets paginate, search and filter server-side; the usage trend chart is in place; accessibility and mobile layout pass the manual keyboard/responsive checks above.

**Rating impact: +8 points.**

## Phase 8: CI/CD, Deployment & Developer Experience

_Goal: Ship fast, safely, and consistently._

**Done**
- [x] `.env.example` for backend and frontend, every variable documented.
- [x] `docker-compose.yml` runs backend + frontend only, both with healthchecks and `service_healthy` dependency; DB and Redis are external (Supabase, Redis Cloud) via `env_file: .env`.
- [x] Compose verified: both services healthy, `/healthz` and `/` return 200, `NEXT_PUBLIC_*` baked at image build.
- [x] CI runs ruff, bandit, mypy, pytest, `tsc`, eslint, `next build`, vitest, trufflehog on PR/push.
- [x] Backend suite green (299 tests) and frontend suite green (133 tests) locally.
- [x] Coverage gates raised to 80: `ci.yml` `--cov-fail-under=80`; vitest 80/80/70/80 (lines/functions/branches/statements).
- [x] CD builds and pushes both images to GHCR; Vercel preview deploy on `main` with `/healthz` gate; Vercel production deploy on release.
- [x] FastAPI serves `/docs` and `/redoc` with title, version, description and per-router tags; frontend uses hand-maintained TS types (allowed by this phase).

**Out of scope (solo/local setup, waived)**
- [ ] **Makefile / justfile** — convenience only; commands are short and typed directly.
- [ ] **Backend deployment** — image is pushed to GHCR but never deployed. Only pays off with real users or a public demo.
- [ ] **Production health gate + rollback** — no production backend deploy exists to gate.
- [ ] **Branch protection on `main`** — solo repo, no PR review flow to protect.

**Definition of Done (waived items excluded):** every push runs full test+lint+build with 80% gates; compose boots the app against real services; frontend deploys on `main`.

**Rating impact: +5 points.**

## Phase 9: Documentation, Performance & Scale

_Goal: Production-grade docs and the ability to scale beyond a single user._

**Done**
- [x] `/api/runs` and `/api/datasets` list endpoints use offset pagination with `{items,total,limit,offset}`, server-side search/filter/sort and `limit` clamped to 1..100 (`routes/runs.py:352`, `routes/datasets.py:117`).
- [x] Runs list is N+1 free: one count, one page query, one token-usage query, one prompt-version query.
- [x] Route handlers are async for I/O-bound work (LLM, storage, HTTP).
- [x] Coverage re-check: backend 83.4%, frontend 88.6% lines — both above 80%.
- [x] `GET /api/runs/{id}` accepts `limit`/`offset` (clamped 1..500) and returns `results_total`, `limit`, `offset`; no `limit` keeps the full payload, so existing callers are unchanged (`routes/runs.py:725`, tests in `tests/test_run_detail.py`).
- [x] Composite indexes on the hot columns: `datasets.user_id`, `runs.dataset_id`, `runs.created_at`, `results.run_id`, `token_usage.run_id` (`models.py`).

**Remaining** (verified against current source)
- [ ] **Indexes on live Supabase** — `index=True` only reaches fresh databases; `create_all` skips existing tables. Do: run the five `CREATE INDEX IF NOT EXISTS` statements once in the Supabase SQL editor so live and model schema agree.
- [ ] **Job queue + workers** — runs are `asyncio.create_task` in `runner.py:121` and `judge.py:296`; a restart kills in-flight runs. Do: enqueue `run_id` to Redis (already connected) with a worker loop in a separate process/container that pops and executes, plus a stale-run sweeper that marks `running` runs failed after a restart. Largest item in this phase.
- [ ] **Load test** — no concurrency or latency test exists, no load tool in `backend/requirements.txt`. Do: script 50 concurrent `/api/runs` list calls against a seeded DB, record p95; assert < 2s. A plain `asyncio` + `httpx` script is enough; keep it out of CI (needs a live server) and record numbers in the roadmap.
- [ ] **Object storage abstraction** — `supabase.storage.from_(...)` is called directly in `routes/datasets.py:97,236`, `routes/runs.py:145`, `main.py:200`. Do: one `StorageBackend` protocol (`upload`, `download`, `signed_url`, `health`), a `SupabaseStorage` implementation, a factory reading `STORAGE_BACKEND`; call sites depend on the factory, not the SDK.
- [ ] **Blocking DB calls in sync routes** — `routes/user.py` handlers at lines 21/48/73/93 and `auth.py` `google_callback`/`logout` are sync `def` with SQLModel sessions, so they run on the threadpool. Do: convert to `async def` and keep DB calls as-is, or leave them and document the threadpool trade-off; only the OAuth callback and `logout` are on hot paths.
- [ ] **`docs/` suite** — no `docs/` directory, no `CONTRIBUTING.md`, no `SECURITY.md`. Do: `docs/index.md` (overview + quickstart), `docs/api.md` (point at `/docs`, list endpoints), `docs/datasets.md` (CSV format), `docs/auth.md`, `docs/providers.md` (OpenAI/Ollama judge setup), plus `CONTRIBUTING.md` and `SECURITY.md` at root.
- [ ] **`ARCHITECTURE.md` and `DECISIONS/` ADRs** — neither exists. Do: one-page architecture with the request→runner→judge flow, plus short ADRs for provider abstraction, JWT vs sessions, offset pagination, 429 handling, Supabase-as-storage.
- [ ] **README badges** — no shields.io badge in `README.md`. Do: CI status + coverage (Codecov or a static badge with the measured %), license, Python/Node versions. Cheap; depends on the CI workflow name only.
- [ ] **Pen-test checklist** — no recorded audit. Do: `docs/security.md` table of SQLi, XSS, IDOR, auth-bypass, CSRF, SSRF, upload abuse — each with the code path checked, the test that covers it, and the verdict. Several checks already pass (`_csv_cell` formula-injection guard, ownership checks in prompts/datasets/runs); record them, don't re-implement.

**Definition of Done:** Docs complete; paginated endpoints; background workers; p95 < 2s API; final security self-audit passed.

**Rating impact: +7 points** (brings total to ~85+).

---

## Rating Checklist — How to Reach 85+/100

| Area                       | Target           | Phase   |
| -------------------------- | ---------------- | ------- |
| Core correctness           | 25–30 / 30       | 0, 2, 7 |
| Code quality & correctness | 18–20 / 20       | 0, 2, 3 |
| Testing & reliability      | 13–15 / 15       | 1, 8    |
| Security & ops             | 13–15 / 15       | 3, 6, 9 |
| Enterprise polish          | 8–10 / 10        | 4       |
| Multi-provider flexibility | 4–5 / 5          | 5       |
| Documentation & DX         | 4–5 / 5          | 8, 9    |
| **Total**                  | **85–100 / 100** |         |

**Order of execution:** Phase 0 → 1 → 2 → 3 → 5 → 4 → 6 → 7 → 8 → 9.  
Do not skip Phase 0; the DI and import bugs will break every phase that follows.

**Merge rule:** No feature branch merges to `main` without passing CI, coverage gate, and at least one approval.
