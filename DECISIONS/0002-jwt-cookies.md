# 0002 — JWT in HttpOnly cookies

**Context.** The frontend and API are separate origins in development and may be separate domains in deployment. Auth state must survive reloads and must not be readable by JavaScript.

**Decision.** A short-lived `jwt` cookie (`HttpOnly`, `Secure`, `SameSite=None`) carries identity. A separate opaque `refresh_token` cookie, scoped to `/api/auth/refresh`, rotates on every refresh; only its hash is stored. No server-side session table for access.

**Consequences.** No session storage on the API, so instances are stateless. `SameSite=None` requires `Secure`, hence HTTPS-only in practice; plain HTTP breaks login by design. Logout must revoke the refresh token server-side, which it does. CSRF is handled by origin checks because cookies are sent automatically — see `docs/security.md`, which records the no-origin caveat.
