# Arvix Shop Management — React Web + TypeScript API

A web migration of the uploaded Flutter/Dart Arvix Shop Management System. The original Dart source is retained in `docs/original-dart-lib/` for audit/reference. The React application uses TypeScript; the API is Node.js/Express/TypeScript; PostgreSQL is the shared database.

## Migrated functionality

- Administrator login and password change (bcrypt password hashes, signed JWT sessions, login rate limiting).
- Dashboard with today's sales, monthly sales, product/customer counts, outstanding dues, recent invoices, and low-stock warnings.
- Product create/read/update/delete, retail and wholesale prices, purchase cost, categories, units and stock.
- Customer create/read/update/delete, search, account totals, ledger, invoice history and payment collection.
- Retail/wholesale POS billing, search, quantity changes, kilogram increments, manual non-inventory items, discount, paid/due split, invoice generation and print-friendly invoice details.
- Invoice search and payment status.
- JSON business-data backup and restore, including ARVIX records.
- **ARVIX inventory & procurement module:** Retail Center, product variants, supplier directory, reusable per-vendor order journals, sales/shrink-based replenishment suggestions, daily shrink recording, vendor credit requests, and prefilled supplier email drafts. See `docs/ARVIX_REQUIREMENTS.md` for calculations, API routes, limitations and production gaps.
- Shared PostgreSQL data model and transaction-safe checkout (stock checks, decrement, order/items, customer balance, and payment are committed atomically).

## Requirements

- Node.js 20.19+ (Node 22 LTS recommended)
- Docker Desktop with Docker Compose, or a PostgreSQL 16 instance

## Local setup (Windows PowerShell)

1. Extract the ZIP and open a terminal in the `Arvix-react` folder.
2. The ZIP already includes local `.env` files at the project root, `server/.env`, and `client/.env`. Do not copy the example files over them. The root and server database passwords are already matched. The generated administrator credentials are in `server/.env`.
3. Start PostgreSQL:

   ```powershell
   docker compose up -d postgres
   ```

5. Install packages and create the database schema (the ARVIX tables are included in the current schema):

   ```powershell
   npm install
   npm run db:generate
   npm run db:migrate --workspace server -- --name init
   npm run db:seed
   ```

6. Start API and web client:

   ```powershell
   npm run dev
   ```

7. Open `http://localhost:5173`. Sign in with the username/password configured by `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` in `server/.env`.

API health check: `http://localhost:4000/api/health`.

## ARVIX module

After adding the ARVIX module to an existing checkout, apply the new schema with `npm run db:generate` followed by `npm run db:migrate --workspace server -- --name arvix_inventory`. The first initial setup can use the standard `init` migration instead. Read `docs/ARVIX_REQUIREMENTS.md` before treating the replenishment suggestions as purchasing commitments. Vendor email uses a prefilled `mailto:` draft; a true Gmail API integration requires OAuth credentials and is not included.

## Deployment notes

- Use a managed PostgreSQL service and private database networking for production. Do not expose port 5432 publicly.
- Set `JWT_SECRET`, database credentials, CORS origin, and seed credentials through the hosting provider's secret manager. Never commit `.env` files.
- Serve the built client over HTTPS and set `VITE_API_URL` at build time if the API is not at `http://localhost:4000/api`.
- Add automated database backups, monitoring, TLS, and an appropriate retention policy before production use. JSON restore replaces business data and must only be used by trusted administrators.
- The default admin is created only by the seed command, using a bcrypt hash. There is no default plaintext password hardcoded in the app.
- The API rejects overpayments and discounts above subtotal; checkout is transactional and prevents stock overselling using serializable transactions. A concurrent checkout may return HTTP 409 and should be retried by the user.

## Important scope notes

- This is a functional migration of the modules and flows present in the uploaded Dart source, not a byte-for-byte UI clone.
- Flutter's device-local SQLite file cannot be automatically merged into PostgreSQL. If you have real data in `shop.db`, export it and plan a reviewed data import before going live. The JSON backup format here is for this new React/API schema and is not the same as the old SQLite database.
- GST/tax calculation and formal GST invoice fields were not present in the source schema and are not invented here.


## Local environment configuration

The project ZIP includes real local-development environment files:
- Root `.env` is used by Docker Compose for the PostgreSQL password.
- `server/.env` configures the API, database connection, JWT secret, and initial admin account.
- `client/.env` configures the Vite API URL.

These generated values are for local development only. Keep all `.env` files private, rotate credentials before deployment, and use a managed secrets store in production. `.env.example` files are templates only and are not required for local startup.


See `ARCHITECTURE.md` for the current source layout and `SECURITY_REVIEW.md` for source-level security findings and production hardening requirements.
