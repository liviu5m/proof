# 0004 — Retry only transient failures

**Context.** Provider calls fail in two very different ways: rate limits and timeouts (retry works), and auth or validation errors (retry cannot work and hides the real problem).

**Decision.** Retry with exponential backoff on 429 and timeouts. Fail fast on 400/401/403 and other hard errors. Each provider decides what counts as transient; the retry budget and attempt count are reported back on the result so the UI can show `attempts`.

**Consequences.** A bad API key surfaces immediately instead of after three backoffs. Rate-limited runs finish slower but finish. Errors propagate as visible per-question results with an `error` field rather than a swallowed exception, so a partially failed run is diagnosable.
