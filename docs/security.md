# Security self-audit

Reviewed against the current source. "Covered by" names a test file, or "code" when the guarantee is structural and a test would only restate it.

| Risk | Path checked | Covered by | Verdict |
| --- | --- | --- | --- |
| SQL injection | `routes/runs.py` list filters, `routes/datasets.py` | `tests/test_api.py` | Pass — all queries go through SQLModel/SQLAlchemy expressions; user input is bound, never concatenated. `ilike(f"%{search}%")` is a bound parameter, not string-built SQL. |
| XSS | `utils.sanitize_text`, frontend rendering | `tests/test_api.py` | Pass — stored free text is HTML-escaped (`html.escape`, `quote=True`), control characters and null bytes stripped, length capped; React escapes on render. |
| IDOR | `routes/datasets.py`, `routes/runs.py`, `routes/prompts.py` | `tests/test_api.py` | Pass — every per-object route filters on `user_id` (or admin role) and `deleted_at is None`; foreign ids return 404/403, not data. |
| Auth bypass | `utils.verifyUserTokenSession`, `get_current_user`, `require_role` | `tests/test_auth_flows.py` | Pass — routers declare session verification as a dependency, roles are enforced by dependency, refresh tokens are single-use and hashed at rest. |
| CSRF | `utils.verify_csrf` on register/reset/verification routes | `tests/test_auth_flows.py` | Pass with a caveat — `Origin`/`Referer` must match `FRONTEND_URL` when present. A request with neither header is allowed, so any non-browser client that has the cookie can mutate. Cookies are the real boundary. |
| SSRF | `ollama_base_url` / `ollama_base_url_judge` in `RunCreateRequest` | none | **Open by design** — a member can point the server at any URL and make it issue an HTTP request. Accepted because Ollama is meant to be self-hosted at a user-chosen host. Mitigate by allowlisting hosts or blocking link-local/private ranges if this is ever exposed to untrusted users. |
| Upload abuse | `routes/datasets.py` POST, `utils.scan_file` | `tests/test_api.py` | Pass — content type and CSV headers validated before storage, rows validated with line numbers, ClamAV scan when the socket exists, formula-injection guard on export (`_csv_cell`). No size cap beyond the ASGI server's body limit. |
| Secret exposure | `provider_credentials`, logging | `tests/test_api.py` | Pass — provider keys are encrypted at rest and never returned by GET; auth cookies are `HttpOnly`; no route logs a token. |
| Rate limiting / abuse | `rate_limit.py` | `tests/test_rate_limit.py` | Pass — per-user fixed windows for runs and datasets, plus a concurrent-run slot (`MAX_CONCURRENT_RUNS`). Fail-open when Redis is absent: a deployment without Redis has no rate limiting. |

## Known gaps

1. SSRF via Ollama base URL, as above.
2. No Redis means no rate limits and no queue — execution falls back in-process.
3. `SECRET_KEY` / `ENCRYPTION_KEY` have no startup check beyond presence; a weak value is accepted.
