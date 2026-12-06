# ARVIX project structure

This project uses a deliberately simple React + Express + Prisma structure. It avoids one-folder-per-feature nesting and avoids unnecessary controller/service layers.

## Frontend

- `client/src/App.tsx` — application shell, navigation, shared state and page coordination.
- `client/src/pages/Dashboard.tsx` — dashboard page.
- `client/src/pages/ArvixInventory.tsx` — ARVIX inventory, vendor and replenishment workspace.
- `client/src/components/AppComponents.tsx` — shared UI pieces used by the pages (stat cards, tables, modal, form field, invoice modal and authentication forms).
- `client/src/services/api.ts` — one authenticated API client.
- `client/src/types/index.ts` — shared application types.
- `client/src/utils/format.ts` — currency and date formatting.
- `client/src/styles.css` — existing application styling.

The remaining operational screens (products, customers, POS, invoices, ledger and settings) are still coordinated by `App.tsx`. Keep the shell focused; extract a screen into `pages/` when it grows or when it can be moved without duplicating state or changing behavior.

## Backend

The current API remains in `server/src/index.ts` to preserve route behavior during this first safe refactor. Prisma schema, migrations and seed data remain under `server/prisma/`. The next backend refactor should move complete route groups into `server/src/routes/` using an injected router context, without changing URL paths or authorization middleware.

## Adding a feature

1. Add a page under `client/src/pages/` for a major screen.
2. Put reusable UI in `client/src/components/`.
3. Put HTTP calls in `client/src/services/` (prefer the shared `apiRequest` client).
4. Put shared types in `client/src/types/`.
5. Keep formatting and pure helpers in `client/src/utils/`.
6. Preserve the existing API contract unless a versioned API change is intentional.
