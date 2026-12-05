# 0005 — Supabase for Postgres and object storage

**Context.** Datasets are CSV files, not rows. Files need upload, download and time-limited links. The project already uses Supabase for Postgres and has a service-role key.

**Decision.** Postgres tables through SQLModel against the Supabase connection string; CSV files in a Supabase Storage bucket. Access goes through `src/storage.py` — a `StorageBackend` protocol with `upload`, `download`, `signed_url`, `health` — selected by `STORAGE_DRIVER`, bucket named by `STORAGE_BUCKET`. The Supabase SDK is sync, so every call is wrapped in `asyncio.to_thread` to keep the event loop free.

**Consequences.** One vendor, one key, no extra service to run. The SDK is confined to one module, so moving to S3/R2/local disk is a new class plus a driver name — no route changes. Files are addressed by path (`<user_id>/<uuid8>_<name>.csv`) and ownership is enforced by the database row, not by storage permissions. Tests substitute a fake backend; nothing touches the network.
