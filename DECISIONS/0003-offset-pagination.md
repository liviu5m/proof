# 0003 — Offset pagination

**Context.** The runs list is the hot read path. It needs stable page sizes, a total count for the UI, and the ability to jump to a page. Runs are written by workers while users read.

**Decision.** Offset pagination with a single count query plus one page query: `{items, total, limit, offset}`, `limit` clamped to 1..100. Search, status filter and sort are applied in SQL. Related rows (token usage, prompt versions) are fetched in one query each, never per item.

**Consequences.** No N+1. `total` costs one extra count on every list call — acceptable at current sizes and covered by an index on `runs.created_at`. Deep offsets degrade as rows are inserted during paging: an item can shift between pages. If that becomes visible, move to keyset pagination on `(created_at, id)`; the response envelope already carries what the UI needs.
