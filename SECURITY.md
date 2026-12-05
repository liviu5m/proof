# Security Policy

## Supported versions

Only the latest commit on `main` is supported. This is a self-hosted project: fixes ship as commits, not backports.

## Reporting a vulnerability

Do not open a public issue for a security problem. Use GitHub's private vulnerability reporting on this repository ("Security" tab → "Report a vulnerability"), or email the maintainer address on the GitHub profile.

Include: affected route or module, a reproduction, and the impact you believe it has.

Expect an acknowledgement within a few days. This is a solo-maintained project, so please do not publish before a fix or a coordinated disclosure date.

## Scope

In scope: authentication and session handling, authorization and ownership checks, file upload handling, SQL construction, outbound request handling (SSRF), secret handling in logs and error responses.

Out of scope: findings that require the attacker to already control the host or the database; missing hardening headers on a local dev server; rate-limit values that are intentionally configurable.

## Deployment expectations

- `SECRET_KEY` and `ENCRYPTION_KEY` must be real random values, not the defaults.
- Serve over TLS. Cookies are `Secure` and `SameSite=None`, so plain HTTP breaks login by design.
- Set `FRONTEND_URL` — CSRF checks compare `Origin`/`Referer` against it.
- Run a worker as a separate process; do not expose Redis ports.

A standing self-audit with per-risk verdicts lives in [docs/security.md](docs/security.md).
