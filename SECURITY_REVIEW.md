# Security review notes

This is a source-level review of the supplied project, not a penetration test or production certification.

## Controls present in the supplied code

- API uses Helmet security headers and disables `X-Powered-By`.
- CORS is restricted to the configured `CLIENT_ORIGIN` allowlist.
- API JSON body parsing is limited to 2 MB.
- Authentication routes have an IP-based rate limit.
- Protected `/api` routes use JWT authentication.
- Passwords are stored with bcrypt hashing (cost factor 12).
- JWT secret startup validation requires at least 32 characters.
- Request bodies are validated with Zod for the main business operations.
- Checkout and stock shrink workflows use database transactions.
- Error responses avoid returning raw stack traces to clients.
- Environment files are excluded from Git.

## Items that still need attention before production

1. **Browser token storage:** JWT is stored in `sessionStorage`. This is exposed to JavaScript and can be stolen by an XSS flaw. A production deployment should consider an HttpOnly, Secure, SameSite cookie design with CSRF protection.
2. **Backup restore validation:** restore currently accepts arrays containing `z.any()`. It is authenticated and transactional, but imported records need strict per-entity schemas, relationship checks and explicit size/row limits before production.
3. **Login abuse controls:** the current rate limit is IP-based and applies to auth routes. Add account-aware throttling, monitoring and alerting for production.
4. **Authorization model:** the current application has a single administrator-style user model. Add role/permission checks before introducing staff accounts or multi-tenant use.
5. **Operational controls:** configure HTTPS, secure database network access, database backups, secret rotation, dependency scanning and centralized audit logging in deployment.
6. **Testing:** run frontend/backend builds, API authorization tests, restore tests, dependency audit and regression tests in an environment with dependencies and PostgreSQL installed.

## Environment files

The ZIP contains generated local-development files:
- root `.env` — Docker Compose PostgreSQL password.
- `server/.env` — API/database/JWT/seed-admin settings.
- `client/.env` — Vite API base URL.

These values are for local development only. Do not commit them or reuse them in production. Replace them with production secrets from a secret manager before deployment. The seed admin password is in `server/.env`.
