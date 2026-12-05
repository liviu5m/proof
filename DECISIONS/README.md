# Decision records

Short records of the choices that are expensive to reverse. Format: context, decision, consequences.

| ADR | Decision |
| --- | --- |
| [0001](0001-provider-abstraction.md) | Provider abstraction behind one interface |
| [0002](0002-jwt-cookies.md) | JWT in HttpOnly cookies instead of server sessions |
| [0003](0003-offset-pagination.md) | Offset pagination instead of cursors |
| [0004](0004-retry-policy.md) | Retry only transient failures |
| [0005](0005-supabase-storage.md) | Supabase for Postgres and object storage |
| [0006](0006-redis-queue.md) | Redis list + worker instead of Celery/RQ |
