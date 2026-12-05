# Auth

Two ways in: email + password, or Google OAuth. Both end the same way — a `jwt` cookie plus a rotating `refresh_token` cookie.

## Cookies

| Cookie | Path | Lifetime | Purpose |
| --- | --- | --- | --- |
| `jwt` | `/` | short | Access token; `HttpOnly`, `Secure`, `SameSite=None` |
| `refresh_token` | `/api/auth/refresh` | 7 days | Opaque token, only its hash is stored |

Rotation: every `POST /api/auth/refresh` revokes the presented token and issues a new pair. Reuse of a revoked token returns `401` and clears both cookies.

## Email + password

1. `POST /api/auth/register` — hashes with bcrypt, sends a verification email, does not log the user in.
2. `POST /api/auth/email-verification` — consumes the emailed token.
3. `POST /api/auth/login` — sets cookies; unverified accounts are rejected.

Password reset is a two-step token flow (`/password-reset/request` then `/password-reset/confirm`). Tokens are single-use and expire.

## Google OAuth

1. `GET /api/auth/google` redirects to Google with `openid email profile`.
2. `GET /api/auth/google/callback?code=...` exchanges the code, reads the userinfo endpoint, then either links the account or creates it with `provider="google"`, `verified=true`.
3. Redirects to `${FRONTEND_URL}/dashboard`, or to the frontend with `?error=` when the email already belongs to a credentials account.

The callback runs `async` with a 10s `httpx` timeout so a slow Google response cannot pin a threadpool worker.

## CSRF

Every state-changing route that creates or mails something depends on `verify_csrf`: when `Origin` or `Referer` is present it must match `FRONTEND_URL`. Requests with no origin header (CLI, server-to-server) are allowed, which is why auth cookies are the real boundary.

## Roles

`admin` > `member` > `viewer`.

| Role | Can |
| --- | --- |
| viewer | list and read datasets, prompts, runs |
| member | viewer + create/delete own datasets and runs, manage prompt versions |
| admin | everything, plus list users, change roles, delete users |

Ownership is checked separately: a non-admin gets `403` on another user's dataset, even as a member.

## CLI

The CLI authenticates by user id, not cookies: it resolves or creates a default local user and writes rows directly. It is meant for local use against the same database.
