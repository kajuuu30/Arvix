# ARVIX — Advanced Retail Visibility & Inventory Exchange

ARVIX is an inventory and procurement workspace embedded as a separate module in the Arvix React web app. It uses the same authenticated API and PostgreSQL database, so it can be mounted as a module within a larger ERP without duplicating the identity layer.

## Included in this build

- **Retail Center:** Searchable catalog of all products in the connected store, prices, purchase cost, stock and variants.
- **Variant management / replenishment:** Store named variants and per-variant SKU, stock and prices. Example: Lays → Blue, Red, Yellow.
- **Vendor directory:** Save supplier contact information once, including vendor email and optional CC email.
- **Order Journal:** Create a purchase journal per vendor, save a reusable vendor/product/quantity/cost template, load it on the next order, adjust quantities and review suggestions.
- **Email order draft:** Open a prefilled Gmail compose window with supplier recipient, CC, order lines, quantity, cost and notes. This opens the Gmail UI for the user to review and send; it does not silently send email or create a server-side Gmail API draft. A true Gmail API integration requires Google OAuth and Gmail API credentials.
- **Vendor credit requests:** Record wrong, damaged, short-delivered or expired goods, expected credit amount and status through requested/submitted/approved/rejected/credited.
- **Daily shrink:** Record damaged, expired, spoiled or missing stock. The server reduces base-product or variant stock and records the shrink entry in a single database transaction.
- **Replenishment suggestions:** Uses recent 30-day order quantities and shrink records, available stock, and a 14-day coverage target to calculate a suggested order quantity. Staff must review suggestions before placing orders.
- **Backup / restore:** JSON backup includes the ARVIX suppliers, variants, shrink records, credits, order journals and saved templates as well as existing shop records.

## Suggested quantity model

For base products, the current initial rule is approximately:

`max(0, ceil((30-day sold quantity / 30 + 30-day shrink quantity / 30) × 14 − current stock))`

This is a transparent starter rule, not a demand-forecasting model. It does not yet account for supplier lead time, minimum order quantity, case pack, open purchase orders, promotions, seasonality, stock reservations or variant-specific sales history. Those should be added before relying on automated ordering in a production retailer. Current order data only captures sales against the parent product, not a variant selection, so variant-level sales estimates are provisional until POS checkout is variant-aware.

## Database and API additions

Prisma models: `Supplier`, `ProductVariant`, `ShrinkRecord`, `VendorCredit`, `OrderJournal`, `OrderJournalLine`, `OrderTemplateLine`.

Authenticated API prefix: `/api/arvix`.

- `GET/POST/PUT /suppliers`
- `GET/POST/PUT /variants`
- `GET/POST /shrink`
- `GET/POST /credits`, `PATCH /credits/:id/status`
- `GET /templates/:supplierId`, `POST /templates`
- `GET /suggestions`
- `GET/POST /journals`, `PATCH /journals/:id/status`
- `GET /overview`

## Setup after updating

Run the normal setup in the root README, then generate the Prisma client and apply a migration containing the new ARVIX tables:

```powershell
npm run db:generate
npm run db:migrate --workspace server -- --name arvix_inventory
npm run dev
```

Use a development database backup before applying migrations to any existing installation. Do not run migrations against a production database without reviewing the generated migration SQL and creating a verified backup.

## Explicit production gaps

- Gmail API integration needs Google Cloud OAuth consent, secure refresh-token storage, and Gmail API scope review. The current feature creates a draft through the local email handler only.
- Vendor email is not proof that the email was delivered. Users must send it and then mark the journal as sent.
- Supplier, shrink, credit and journal APIs are authenticated, but role-based permission policies, multi-store tenant isolation, immutable audit events, approval workflows and idempotency keys should be added before a multi-client production rollout.
- Existing Flutter SQLite data needs a separate, reviewed import; this migration does not silently overwrite or merge existing shop data.
