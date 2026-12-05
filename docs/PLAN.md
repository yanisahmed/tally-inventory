# TallyKhata-Inspired Ledger + Inventory — MVP Plan

Status: **Approved** · Target market: small retail / wholesale merchants in Bangladesh · Stack: Next.js 15 App Router, TypeScript, MongoDB, Tailwind + shadcn/ui

Locked decisions:

1. Bilingual **Bangla + English** from day one (i18n structure allows more locales).
2. Auth = **phone + password** (argon2id), email optional for recovery.
3. **Single owner** login per business in P0; `businessMemberships` schema ready for staff.
4. Sales/purchase **returns are P1**; P0 ships reversal-based **void** only.

---

## 1. Executive summary & positioning

A mobile-first business book for Bangladeshi retail: daily sales, purchases, customer due (বাকি হিসাব), supplier payables, expenses, stock, and a profit estimate — in one app a shop owner can operate with one thumb while a customer waits at the counter.

**Positioning.** TallyKhata owns "who owes me money." Inventory apps own "what's in stock." Nobody does both *simply* for a 1–3 employee shop. We win on three things:

1. **One entry, four ledgers.** A credit sale simultaneously updates stock, the customer ledger, revenue, and COGS — with zero duplicate keying.
2. **Counter speed.** Quick-sale screen posts a 3-item cash sale in under 15 seconds on a 3G phone.
3. **Books that reconcile.** Every taka on the dashboard traces back to an append-only posting. Reports are auditable, not vibes.

**Non-goals that keep us fast.** No double-entry GL, no tax compliance, no POS hardware, no offline sync, no multi-warehouse, no multi-currency, no SMS.

**Architectural stance.** Modular monolith on Next.js App Router. One deployable, one database, ~12 domain modules with hard internal boundaries (route handler → service → repository). Correct shape for one developer, still refactorable later.

---

## 2. MVP scope — P0 / P1 / P2

### P0 — minimum usable release

| Area | P0 content |
|---|---|
| Auth | Phone + password register/login, argon2id, DB-backed sessions, logout, password reset, business onboarding |
| Business | One business per signup (schema allows many); name, owner, phone, address, logo, currency BDT, timezone Asia/Dhaka, `allowNegativeStock`, `defaultLowStockThreshold` |
| Catalog | Products CRUD + archive, SKU, optional barcode, category, unit of measure, cost price, selling price, opening stock, low-stock threshold, search/filter, pagination |
| Inventory | Stock movement ledger (source of truth), atomic stock decrement, manual adjustment with mandatory reason, low-stock list, movement history |
| Customers | CRUD, opening balance, ledger view, record payment received, printable/shareable statement |
| Suppliers | CRUD, opening payable, ledger view, record payment made |
| Sales | Quick sale, line items, per-line + invoice discount, cash/partial/credit, optional customer, auto sale number, receipt print/share, detail view, void with reversal |
| Purchases | Supplier, line items at cost, cash/partial/credit, stock-in, supplier balance, purchase reference, history, void with reversal |
| Payments | Money in / money out, methods (cash, bank, bKash/Nagad/Rocket as MFS), allocation to invoice or opening balance, void with reversal, filterable history |
| Expenses | Category, amount, date, method, note, daily/monthly totals |
| Dashboard | Today's sales/purchases/expenses/collections/payments-out, receivables, payables, stock qty + value, low stock, recent activity, cash vs revenue vs profit separated |
| Reports | Daily sales, sales/purchases/expenses by range, customer dues, supplier payables, stock, low stock, stock movements, collections, estimated gross profit, CSV export |
| Platform | Bilingual UI (bn/en), ৳ formatting, Asia/Dhaka business dates, audit log on financial writes, rate limiting, seed/demo data |

### P1 — after core is stable

Staff logins + roles (owner/manager/cashier) · item-level sales returns & purchase returns · supplier advance/credit carry-forward · cash-drawer (open/close shift) reconciliation · receipt logo + thermal 58/80mm layout · daily summary rollup collection for fast reporting · WhatsApp/SMS statement share · recurring expenses · product bundles · CSV import of products & customers.

### P2 — roadmap only

Multi-warehouse & branch transfers · multi-currency · offline-first sync · POS/barcode hardware · e-commerce & Facebook-shop order intake · automated double-entry export · tax/VAT · payroll · AI forecasting · subscription billing.

---

## 3. Assumptions & out of scope

1. Single inventory location per business in P0 (`locationId` reserved, always `"main"`).
2. Single implicit cash/bank pool per business; we report cash *movement*, not a reconciled drawer balance (drawer = P1).
3. One owner-user per business in P0; `businessMemberships` populated on signup.
4. BDT only, 2 decimals, displayed `৳ 1,234.50`; Bangla numerals display-only per locale.
5. Business day = calendar date in `Asia/Dhaka`, stamped as `businessDate: "YYYY-MM-DD"`.
6. Partial returns/exchanges/refunds are P1; P0 supports full **void** only.
7. Discounts at line and invoice level; no coupon engine, no per-customer price lists.
8. No negative stock unless `business.allowNegativeStock = true` (default `false`).
9. **Database target is MongoDB Atlas** (`MONGODB_URI` swap). Atlas clusters are always replica sets, so multi-document transactions are available in dev, staging, and prod without local replication setup. The developer's local `mongod` 7.0.2 on `127.0.0.1:27017` runs as a **standalone** Windows service (no `--replSet`, `replication:` commented out in `mongod.cfg`) and therefore **cannot run transactions** — it is suitable only for schema/index experiments, never for testing a financial posting.
10. Deployment target is **Vercel** for the Next.js app, with `MONGODB_URI` supplied per environment (Preview/Production) as an encrypted env var. Atlas must allowlist Vercel egress IPs (or `0.0.0.0/0` restricted by least-privilege DB user for Preview).
11. Password-reset email is best-effort in P0; owner-generated reset token in dev if SMTP absent.

**Out of scope in P0:** all P2 items, payroll, VAT, e-commerce sync, SMS/WhatsApp automation, subscription billing, multi-branch.

---

## 4. Personas & user stories

**P1 — রহিম (Rahim), 34, grocery shop, Narayanganj.** Android mid-range, 3G, Bangla-first, types slowly, keeps a khata notebook. Pain: forgets who owes what; can't tell if he made money.
- *As Rahim, I want to record a customer's ৳500 credit sale in three taps so I don't lose the sale while serving the next customer.*
- *As Rahim, I want a list of everyone who owes me money, sorted by amount, so I can collect before Friday.*
- *As Rahim, I want today's sales and profit on one screen so I know whether today was good.*

**P2 — করিম (Karim), 42, wholesale distributor, Chattogram.** 200 SKUs, sells on 15–30 day credit. Pain: stock-outs on fast movers; no idea of true margin.
- *As Karim, I want to see which products are below their low-stock threshold before I place a supplier order.*
- *As Karim, I want a supplier payable report so I can pay fairly across suppliers.*
- *As Karim, I want gross profit that accounts for cost of goods, not just sales minus expenses.*

**P3 — নাসরিন (Nasrin), 29, boutique owner, Dhaka.** Sells on Facebook, takes bKash. Pain: mixes personal and business cash.
- *As Nasrin, I want to record bKash collections separately from cash so my reports are honest.*
- *As Nasrin, I want to share a customer's statement as an image/link so I can settle a dispute.*

---

## 5. Main user flows

**F1 — First run.** Register (phone, password, name) → create business (name, type, address) → optional "add your first 5 products" → empty dashboard with 3 guided actions.

**F2 — Quick cash sale.** `Sales → New` → search/scan product → tap to add line → qty stepper → auto unit price (editable) → payment **Cash / Full** → Save → receipt sheet.
Server: validate stock → transaction { insert sale (`posted`) → insert stockMovements (negative) → `$inc` product.stockMilli → WAC unchanged → insert payment (`in`, cash, allocated) → if customer attached, ledger `invoice` (+) and `payment_received` (−) → auditLog }.

**F3 — Credit sale.** Same, with customer attached and 0 paid. Customer balance increases; receivables increase; **no cash movement**.

**F4 — Partial payment at sale time.** Total ৳1,000, paid ৳400 cash → one payment doc ৳400 allocated; ledger net +৳600; `paymentStatus: partial`, `duePaisa: 600`.

**F5 — Collect a due later.** Customer detail → **Receive payment** → amount, method, note → allocate to oldest open invoices (or explicit invoice) → ledger `payment_received` (−) → cash in. Blocks if amount > outstanding.

**F6 — Purchase on credit.** Supplier + lines at cost → `Credit` → stock increases, WAC recomputed per line, supplier ledger `purchase` (+).

**F7 — Pay a supplier.** Supplier detail → **Pay supplier** → amount ≤ outstanding → ledger `payment_made` (−) → cash out.

**F8 — Stock adjustment.** Product → **Adjust stock** → delta + **required reason** (damage/theft/count correction/expiry) → stockMovement `adjustment` → audit. No revenue effect.

**F9 — Void a wrong sale.** Sale detail → **Void** (confirm + reason) → status `voided`; compensating stockMovements restore stock; payment voided with reversal; ledger reversal entries. Nothing deleted.

**F10 — Daily close.** Dashboard → today's numbers → drill into daily sales report → CSV if needed.

---

## 6. Business rules, ledger model & formulas

### 6.0 Precision, storage, transactions

- **All money = integer poisa** (`1 ৳ = 100 poisa`), field suffix `Paisa`. No floats in the money path.
- **All quantities = integer milli-units** (`1 piece = 1000`, `2.5 kg = 2500`), suffix `qtyMilli`.
- **Rounding:** half-up at the poisa boundary, per line, then summed. Invoice-discount residual goes to the largest line so `Σ lines == total` always.
- **Timestamps** stored as UTC `Date`; **`businessDate: "YYYY-MM-DD"`** stamped at posting in business timezone. Reports group by `businessDate`, never UTC date.
- **Transactions:** every financial write runs inside `session.withTransaction()` with retry on `TransientTransactionError` / `UnknownTransactionCommitResult`. Requires a replica set.

**Decision (recorded):** the app targets **MongoDB Atlas** from Phase 1 onward, and `MONGODB_URI` is an environment variable. Atlas clusters are replica sets by default, so transactions work identically in local-against-Atlas dev, Vercel Preview, and Vercel Production. No local `--replSet` conversion is required.

```bash
# Atlas connection string (.env.local, never committed)
MONGODB_URI="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/tally?retryWrites=true&w=majority"
```

- **Consequence for the local standalone:** `mongod` 7.0.2 as currently installed (`C:\Program Files\MongoDB\Server\7.0`, standalone service on `127.0.0.1:27017`) will throw `Transaction numbers are only allowed on a replica set member or mongos`. Any local run must use the Atlas URI. If a fully offline dev database is ever needed, add a second instance on port 27018 with `--replSet rs0` and its own `dbPath`; do not modify the shared service.
- **Phase 1 guard:** `env.ts` must reject a `MONGODB_URI` whose host is `localhost`/`127.0.0.1` unless `ALLOW_STANDALONE_DB=true` is explicitly set, and the boot health check must call `hello` and fail fast with a clear message when `setName` is absent.

### 6.1 Single-ledger model (prevents double counting)

One `ledgerEntries` collection, discriminated by `partyType: "customer" | "supplier"`. **Sign convention: positive = party owes business.**

| Party | Entry type | Sign | Meaning |
|---|---|---|---|
| customer | `opening` | + | Opening due |
| customer | `invoice` | + | Credit sale posted |
| customer | `payment_received` | − | Money collected |
| customer | `sales_return` | − | P1 |
| customer | `write_off` | − | Bad debt (P1) |
| customer | `adjustment` | ± | Manual correction, reason required |
| supplier | `opening` | + | Opening payable |
| supplier | `purchase` | + | Credit purchase posted |
| supplier | `payment_made` | − | Money paid |
| supplier | `purchase_return` | − | P1 |
| supplier | `adjustment` | ± | Manual correction |

`outstanding = Σ ledgerEntries.amountPaisa` — computed, never hand-maintained. `customers.balancePaisa` / `suppliers.balancePaisa` are **caches** refreshed in the same transaction and asserted by a reconciliation test.

**Six strictly separate concepts:**

| Concept | Source of truth | Formula |
|---|---|---|
| Revenue | `sales` (posted) | `Σ sales.subtotalPaisa − lineDiscountsPaisa − invoiceDiscountPaisa` |
| Cash movement | `payments` only | `Σ in − Σ out − Σ expenses paid non-credit` |
| Receivable | `ledgerEntries` (customer) | `Σ amountPaisa` |
| Payable | `ledgerEntries` (supplier) | `Σ amountPaisa` |
| Inventory value | `products` | `Σ stockMilli × avgCostPaisa / 1000` |
| Estimated gross profit | `sales` line COGS snapshot | `Σ (netLineRevenue − lineCogs)` |

Rule: **a sale is never cash.** Only a `payments` document creates cash. ৳1,000 credit sale = revenue 1,000, cash 0, receivable 1,000. ৳1,000 cash sale = revenue 1,000, cash 1,000, receivable 0. Expenses never touch inventory; purchases never touch expenses.

### 6.2 Inventory valuation — moving weighted average cost (WAC)

- **Purchase (+qty at unitCost):** `newAvg = round((oldStockMilli*oldAvg + inMilli*inCost) / (oldStockMilli + inMilli))`
- **Sale:** avg unchanged; line snapshots `unitCostPaisa = product.avgCostPaisa`; `cogsPaisa = qtyMilli*unitCost/1000`
- **Adjustment +qty:** valued at current avg. **Adjustment −qty:** removed at current avg, no P&L effect in P0.
- **Opening stock:** avg from `openingUnitCostPaisa`; if absent derive from selling price × `openingCostRatio` — never silently zero.

*Trade-off:* WAC is O(1), single-pass, stable for high-volume shops; COGS never drifts because sale lines snapshot unit cost. FIFO gives better commodity margin accuracy but needs layer bookkeeping — P2.

### 6.3 Status machines

- **Sale:** (client-only draft) → `posted` → `voided`. `paymentStatus: unpaid | partial | paid` derived from allocations, cached, asserted in tests.
- **Purchase:** `posted` → `voided`. No draft persistence in P0.
- **Payment:** `posted` → `voided` (voiding re-opens the invoice).
- **Product:** `active` → `archived` (soft; hidden from new sales, keeps history).

### 6.4 Specific rules

1. **Cash vs credit sale:** decided by `paidPaisa`. 0 → credit; ≥ total → paid; between → partial. Every paid amount materializes a `payments` doc.
2. **Overpayment:** `paymentAmount ≤ invoiceOutstanding`; else `AMOUNT_EXCEEDS_OUTSTANDING` (advances are P1).
3. **Opening balances:** once per party; editable only while no posted transactions exist; afterwards corrections use `adjustment`.
4. **Cost vs price:** purchase lines carry `unitCostPaisa` (moves WAC); sale lines carry `unitPricePaisa` (revenue). Never conflate.
5. **Negative stock:** atomic conditional update — `findOneAndUpdate({_id, businessId, stockMilli:{$gte: qty}}, {$inc:{stockMilli:-qty}})`; no match → `INSUFFICIENT_STOCK` naming the product. Guard skipped only if `allowNegativeStock`.
6. **Duplicate submissions:** `Idempotency-Key` header required on POST for sales/purchases/payments/expenses; unique `{businessId, key}` in `idempotencyKeys`; replays return the stored response.
7. **Concurrency:** atomic `$inc` inside the transaction + retry; two sales of the last unit → exactly one commits; the other gets `INSUFFICIENT_STOCK`/`CONFLICT`.
8. **Discounts:** line discount in poisa off that line; invoice discount allocated proportionally by net line total, residual to the largest line. Both cut revenue and gross profit; neither changes COGS.
9. **Expenses:** reduce estimated net profit only — never revenue, COGS, or inventory.
10. **Voiding:** never deletes. Pos-negated reversal entries, reason required, `voidedBy`/`voidedAt` recorded, downstream payments voided in the same transaction.
11. **Rounding:** no floating point; `shared/money.ts` is the only module allowed to divide by 100.
12. **Dates:** backdating allowed up to `maxBackdateDays` (default 90); future dates rejected.

### 6.5 Transaction effect matrix

| Event | Stock | StockMovement | Customer ledger | Supplier ledger | Cash | Revenue | COGS | Expense |
|---|---|---|---|---|---|---|---|---|
| Cash sale | −qty | `sale` −qty | — (or ± if customer attached) | — | in = total | +net | +cogs | — |
| Credit sale | −qty | `sale` −qty | +total | — | — | +net | +cogs | — |
| Partial sale | −qty | `sale` −qty | +(total−paid) | — | in = paid | +net | +cogs | — |
| Payment received | — | — | −amount | — | in | — | — | — |
| Purchase cash | +qty | `purchase` +qty | — | — | out = total | — | — | — |
| Purchase credit | +qty | `purchase` +qty | — | +total | — | — | — | — |
| Payment made | — | — | — | −amount | out | — | — | — |
| Adjustment | ±qty | `adjustment` | — | — | — | — | — | — |
| Void sale | +qty | `sale_void` +qty | reverse entries | — | reversal out | −net | −cogs | — |
| Expense | — | — | — | — | out if paid | — | — | +amount |

### 6.6 Report assumptions (printed in each report footer)

- **Daily sales** = posted sales for that `businessDate`, net of discounts, no tax in P0.
- **Estimated gross profit** = `Σ net line revenue − Σ lineCogs`; excludes delivery/rent/salaries. Labelled *estimated*.
- **Net profit (estimate)** = gross profit − expenses in range.
- **Customer due** = `Σ ledgerEntries` as of end-of-range.
- **Stock value** = WAC at report time (not historical).
- **Collections** = payments `direction: in`, broken down by method.
- **Cash position** = payments in − out − expenses paid (a movement figure, not a drawer count).

---

## 7. Database design (MongoDB + Mongoose)

**Driver: Mongoose.** Schema-level validation, `timestamps`, index declarations, and session plumbing in one place — replaces a hand-rolled validation layer for a solo dev. Performance edge of the raw driver is irrelevant at this scale. Explicit mitigation: **no pre-save hooks that mutate stock or money**; all business logic lives in services.

**Common fields:** `_id: ObjectId`, `businessId: ObjectId`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`.

**Reference strategy:** reference across collections; embed `sales.lines`, `purchases.lines`, `payments.allocations` (bounded, written and read as a unit).

### 7.1 Collections

```js
// users
{ _id, phone: "+8801712345678", phoneNormalized, passwordHash, name, email?, emailVerifiedAt?,
  locale: "bn"|"en", status: "active"|"suspended", lastLoginAt,
  resetTokenHash?, resetTokenExpiresAt? }
// unique: phoneNormalized ; sparse unique: email
```

```js
// sessions
{ _id, userId, tokenHash, userAgent, ip, expiresAt, revokedAt?, lastSeenAt }
// unique: tokenHash ; TTL index on expiresAt (expireAfterSeconds: 0)
```

```js
// businesses
{ _id, ownerUserId, name, ownerName, phone, address, logoUrl?,
  currency: "BDT", timezone: "Asia/Dhaka", localeDefault: "bn",
  allowNegativeStock: false, defaultLowStockThresholdMilli: 5000,
  maxBackdateDays: 90, status: "active"|"archived" }
```

```js
// businessMemberships
{ _id, businessId, userId, role: "owner"|"manager"|"cashier",
  status: "active"|"invited"|"revoked", invitedAt?, acceptedAt?, permissions: [] }
// unique: {businessId, userId}
```

```js
// categories
{ _id, businessId, name, nameBn?, sortOrder, archivedAt? }
// unique: {businessId, name}
```

```js
// products
{ _id, businessId, name, nameBn?, sku, barcode?, categoryId?,
  unit: "piece"|"kg"|"gram"|"litre"|"ml"|"box"|"dozen"|"bag"|"bundle",
  costPricePaisa, sellingPricePaisa,
  stockMilli: 0, avgCostPaisa: 0,
  lowStockThresholdMilli: 5000,
  status: "active"|"archived", archivedAt?, imageUrl? }
// unique: {businessId, sku} ; sparse unique: {businessId, barcode}
// index: {businessId, status, name}, {businessId, stockMilli}
```

```js
// stockMovements   (append-only source of truth)
{ _id, businessId, productId,
  type: "opening"|"purchase"|"sale"|"adjustment"|"sale_void"|"purchase_void"|"sales_return"|"purchase_return",
  qtyMilli: -3000, unitCostPaisa: 4500, balanceQtyMilliAfter: 12000,
  refType: "sale"|"purchase"|"adjustment"|"opening", refId, refNumber,
  businessDate: "2026-12-05",
  reason?: "damage"|"theft"|"count_correction"|"expiry"|"other",
  note?, createdBy, createdAt }
// index: {businessId, productId, createdAt:-1}, {businessId, refType, refId}, {businessId, businessDate}
```

```js
// customers
{ _id, businessId, name, phone, phoneNormalized?, address?, note?,
  openingBalancePaisa: 0, balancePaisa: 0, status: "active"|"archived", archivedAt? }
// partial unique: {businessId, phoneNormalized} ; index: {businessId, status, name}, {businessId, balancePaisa:-1}
```

```js
// suppliers
{ _id, businessId, name, companyName?, phone, phoneNormalized?, address?, note?,
  openingBalancePaisa: 0, balancePaisa: 0, status, archivedAt? }
// same index set as customers
```

```js
// ledgerEntries    (append-only, both party types)
{ _id, businessId, partyType: "customer"|"supplier", partyId, partyNameSnapshot,
  entryType: "opening"|"invoice"|"payment_received"|"payment_made"|"purchase"
           |"sales_return"|"purchase_return"|"adjustment"|"write_off"|"reversal",
  amountPaisa: 60000,            // signed; + = party owes business
  balanceAfterPaisa: 60000,      // snapshot for statement rendering
  refType: "sale"|"purchase"|"payment"|"opening"|"adjustment"|"reversal", refId,
  businessDate, method?, note?, reversalOfId?, createdBy, createdAt }
// index: {businessId, partyType, partyId, createdAt:-1}, {businessId, businessDate}, {businessId, refType, refId}
// NO updates, NO deletes
```

```js
// sales
{ _id, businessId, saleNumber: "S-2026-000123", customerId?, customerNameSnapshot?,
  businessDate,
  lines: [{ productId, nameSnapshot, unit, qtyMilli: 3000, unitPricePaisa: 6000,
            lineDiscountPaisa: 0, lineTotalPaisa: 18000,
            unitCostPaisa: 4500, lineCogsPaisa: 13500 }],
  subtotalPaisa: 18000, lineDiscountsPaisa: 0, invoiceDiscountPaisa: 0,
  totalPaisa: 18000, paidPaisa: 0, duePaisa: 18000,
  paymentStatus: "unpaid"|"partial"|"paid",
  paymentIds: [], stockMovementIds: [], notes?,
  status: "posted"|"voided", voidedAt?, voidedBy?, voidReason? }
// unique: {businessId, saleNumber} ; index: {businessId, businessDate, status}, {businessId, customerId, businessDate:-1}
```

```js
// purchases    (mirror of sales, cost-oriented)
{ _id, businessId, purchaseNumber: "P-2026-000045", supplierId, supplierNameSnapshot, businessDate,
  lines: [{ productId, nameSnapshot, unit, qtyMilli, unitCostPaisa, lineTotalPaisa,
            prevStockMilli, prevAvgCostPaisa, newAvgCostPaisa }],
  subtotalPaisa, invoiceDiscountPaisa, totalPaisa, paidPaisa, duePaisa,
  paymentStatus, paymentIds: [], stockMovementIds: [], notes?,
  status: "posted"|"voided", voidedAt?, voidedBy?, voidReason? }
// unique: {businessId, purchaseNumber} ; index: {businessId, businessDate, status}, {businessId, supplierId}
```

```js
// payments    (every real money movement)
{ _id, businessId, direction: "in"|"out",
  partyType: "customer"|"supplier"|"none", partyId?, partyNameSnapshot?,
  amountPaisa: 40000, method: "cash"|"bank"|"mfs"|"cheque", methodRef?,
  allocations: [{ docType: "sale"|"purchase"|"opening", docId, amountPaisa }],
  businessDate, note?, status: "posted"|"voided",
  voidedAt?, voidedBy?, voidReason?, idempotencyKey }
// unique: {businessId, idempotencyKey} ; index: {businessId, businessDate, direction}, {businessId, partyType, partyId}
```

```js
// expenses
{ _id, businessId,
  category: "rent"|"utilities"|"salary"|"transport"|"packaging"|"food"|"maintenance"|"other",
  amountPaisa: 150000, businessDate, method: "cash"|"bank"|"mfs"|"cheque"|"unpaid",
  description, reference?, status: "posted"|"voided",
  voidedAt?, voidedBy?, idempotencyKey }
// index: {businessId, businessDate}, {businessId, category, businessDate}
```

```js
// idempotencyKeys
{ _id, businessId, key, endpoint, requestHash, responseStatus, responseBody, createdAt }
// unique: {businessId, key} ; TTL 7 days
```

```js
// counters
{ _id, businessId, name: "sale"|"purchase", value: 123 }
// unique: {businessId, name}
```

```js
// auditLogs
{ _id, businessId, userId, action, entityType, entityId, before?, after?, ip, userAgent, createdAt }
// index: {businessId, createdAt:-1}, {businessId, entityType, entityId} ; TTL 400 days
```

### 7.2 Justification / deliberate omissions

- **Merge** customer + supplier ledger into one `ledgerEntries` — same code path, one reconciliation query, half the indexes.
- **Omit** `inventorySnapshots` (recompute from movements), `paymentAllocations` (bounded embed), `dailySummaries` (P1), `warehouses` (single location), `taxRates` (no tax).
- **Keep** `auditLogs` — voided financial docs must be explainable to owner and support.
- **Keep** `idempotencyKeys` — cheaper than debugging a double-posted ৳50,000 purchase.

### 7.3 Cross-business isolation

1. `businessId` comes from the **session only** — never from body/query.
2. Every repository method takes `ctx: { businessId, userId }` and injects it into the filter (custom ESLint rule flags repos without a business filter).
3. Referenced ids (`customerId`, `productId`, `supplierId`) are validated to belong to `ctx.businessId` before use.
4. Foreign ids return **404**, not 403 (don't confirm existence).

### 7.4 Deletion policy

`products`, `customers`, `suppliers`, `categories` → archive only. `sales`, `purchases`, `payments`, `expenses` → void only. `ledgerEntries`, `stockMovements` → immutable. `users` → suspended. `businesses` → archive + export.

---

## 8. API specification

**Conventions.** Base `/api`. Responses `{ data, meta? }` or `{ error: { code, message, fields?, requestId } }`. Cookie session auth (`sid`). Every route: `requireAuth` → `requireBusiness` (from session) → Zod parse → service → serialize.

Error codes: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `422 BUSINESS_RULE_VIOLATION` (`INSUFFICIENT_STOCK`, `AMOUNT_EXCEEDS_OUTSTANDING`, `ALLOCATION_MISMATCH`, `CUSTOMER_REQUIRED_FOR_CREDIT`), `429 RATE_LIMITED`, `500 INTERNAL`.

### Auth
| M | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/register` | phone, password, name, businessName → user + business + membership + session |
| POST | `/auth/login` | phone + password → session cookie (5/15min rate limit per IP+phone) |
| POST | `/auth/logout` | revoke session |
| GET | `/auth/me` | user + businesses + active business |
| POST | `/auth/password/forgot` | reset token (rate-limited) |
| POST | `/auth/password/reset` | token + newPassword |

```http
POST /api/auth/register
{ "phone": "01712345678", "password": "S3cret-pass", "name": "রহিম উদ্দিন", "businessName": "রহিম স্টোর" }
→ 201 { "data": { "user": { "id": "...", "name": "রহিম উদ্দিন", "locale": "bn" },
                  "business": { "id": "...", "name": "রহিম স্টোর", "currency": "BDT" } } }
Validation: phone normalized to +8801XXXXXXXXX; password ≥ 8 and not common-listed; businessName 2–80 chars.
```

### Business
`GET /businesses/:id` · `PATCH /businesses/:id` (whitelist: name, ownerName, phone, address, logoUrl, localeDefault, allowNegativeStock, defaultLowStockThresholdMilli) · `GET/PATCH /businesses/:id/settings`

### Dashboard
`GET /dashboard?date=2026-12-05`

```json
{ "data": {
  "date": "2026-12-05",
  "sales": { "amountPaisa": 1250000, "count": 18 },
  "purchases": { "amountPaisa": 600000, "count": 3 },
  "expenses": { "amountPaisa": 150000 },
  "collections": { "amountPaisa": 450000 },
  "paymentsOut": { "amountPaisa": 200000 },
  "cashMovement": { "inPaisa": 1450000, "outPaisa": 950000, "netPaisa": 500000 },
  "receivables": { "totalPaisa": 3250000, "customersCount": 24 },
  "payables": { "totalPaisa": 1800000, "suppliersCount": 6 },
  "inventory": { "unitsMilli": 450000, "estimatedValuePaisa": 9800000, "productCount": 62 },
  "lowStock": [{ "productId": "...", "name": "চিনি", "stockMilli": 2000, "thresholdMilli": 5000 }],
  "recent": [{ "type": "sale", "ref": "S-2026-000123", "amountPaisa": 18000, "at": "..." }]
} }
```

### Products / inventory
`GET /products?q=&categoryId=&status=&lowStock=true&page=1&limit=20&sort=name|stock|updatedAt`
`POST /products` · `GET /products/:id` · `PATCH /products/:id` (never stock) · `POST /products/:id/archive`
`POST /products/:id/adjust-stock` `{ qtyDeltaMilli, reason, note }`
`GET /products/:id/movements?from=&to=&page=`
`GET /inventory/low-stock` · `GET /inventory/valuation`
`GET/POST /categories` · `PATCH /categories/:id`

```http
POST /api/products            Idempotency-Key: <uuid>
{ "name": "চিনি", "nameBn": "চিনি", "sku": "SUG-001", "barcode": "8901234567890",
  "categoryId": "...", "unit": "kg", "costPricePaisa": 9500, "sellingPricePaisa": 11000,
  "openingStockMilli": 50000, "openingUnitCostPaisa": 9500, "lowStockThresholdMilli": 10000 }
→ 201 { "data": { "id": "...", "sku": "SUG-001", "stockMilli": 50000, "avgCostPaisa": 9500 } }
```

### Customers / suppliers (mirrored)
`GET /customers?q=&hasDue=true&page=&sort=balance|name` · `POST /customers` · `GET /customers/:id` · `PATCH /customers/:id` · `POST /customers/:id/archive`
`GET /customers/:id/ledger?from=&to=&page=` · `GET /customers/:id/statement?from=&to=&format=pdf|html`
`POST /customers/:id/opening-balance` (once) · `POST /customers/:id/payments`
Same set under `/suppliers`, plus `POST /suppliers/:id/payments`.

### Sales
`GET /sales?from=&to=&customerId=&paymentStatus=&status=&page=&sort=` · `POST /sales` · `GET /sales/:id` · `POST /sales/:id/void` `{ reason }` · `GET /sales/:id/receipt?format=html|pdf`

```http
POST /api/sales            Idempotency-Key: <uuid>
{ "customerId": null, "businessDate": "2026-12-05",
  "lines": [{ "productId": "...", "qtyMilli": 3000, "unitPricePaisa": 6000, "lineDiscountPaisa": 0 }],
  "invoiceDiscountPaisa": 0, "paidPaisa": 18000, "paymentMethod": "cash", "notes": "" }
→ 201 { "data": { "id": "...", "saleNumber": "S-2026-000123", "totalPaisa": 18000,
                  "paidPaisa": 18000, "duePaisa": 0, "paymentStatus": "paid", "status": "posted" } }
Rules: paidPaisa = 0 ⇒ customerId required; paidPaisa > 0 ⇒ method required;
       businessDate ≤ today and ≥ today − maxBackdateDays; stock guard unless allowNegativeStock.
```

### Purchases
`GET /purchases?...` · `POST /purchases` · `GET /purchases/:id` · `POST /purchases/:id/void` — same shape with `unitCostPaisa` and required `supplierId`.

### Payments
`GET /payments?from=&to=&direction=&method=&partyId=&page=` · `POST /payments` · `GET /payments/:id` · `POST /payments/:id/void`

```http
POST /api/payments         Idempotency-Key: <uuid>
{ "direction": "in", "partyType": "customer", "partyId": "...", "amountPaisa": 50000,
  "method": "mfs", "methodRef": "bKash TRX9F2K1", "businessDate": "2026-12-05",
  "allocations": [{ "docType": "sale", "docId": "...", "amountPaisa": 50000 }], "note": "বাকি পরিশোধ" }
→ 201 { "data": { "id": "...", "amountPaisa": 50000, "remainingOutstandingPaisa": 10000 } }
```

### Expenses
`GET /expenses?from=&to=&category=&page=` · `POST /expenses` · `PATCH /expenses/:id` (same-day only) · `POST /expenses/:id/void` · `GET /expenses/summary?groupBy=day|month&from=&to=`

### Reports (each returns `{ data, meta: { assumptions: [...] } }`)
`/reports/sales?from=&to=&groupBy=day|product|customer`
`/reports/purchases?from=&to=&groupBy=day|product|supplier`
`/reports/expenses?from=&to=` · `/reports/customer-dues?asOf=` · `/reports/supplier-payables?asOf=`
`/reports/stock?categoryId=&includeZero=` · `/reports/low-stock`
`/reports/stock-movements?productId=&from=&to=` · `/reports/collections?from=&to=`
`/reports/gross-profit?from=&to=&groupBy=day|product`
`/reports/:name/export.csv?...` → RFC-4180 CSV with UTF-8 BOM.

**Idempotency.** Client generates a UUID per submit intent (stable across retries, regenerated on form reset). Server inserts into `idempotencyKeys` inside the same transaction; duplicate key → return stored `responseStatus`/`responseBody`. TTL 7 days.

---

## 9. UX / UI plan

**Design language.** 16px base; `Noto Sans Bengali` + `Inter` self-hosted subset; 48px min touch targets; ৳ figures in tabular numerals 20–28px; deep green accent, amber for due, red only for destructive; bottom nav on mobile, sidebar ≥1024px; no decorative animation beyond 150ms sheets.

**Navigation.**
- Mobile bottom bar: **হোম · বিক্রি (center FAB) · পণ্য · হিসাব · আরও**
- "More" sheet: Customers, Suppliers, Purchases, Expenses, Reports, Settings, Language, Logout.
- Desktop sidebar: Dashboard, Sales, Purchases, Products, Customers, Suppliers, Payments, Expenses, Reports, Settings.
- Header: business switcher, language toggle, connection indicator.

**Screens (P0).**
1. **Dashboard** — 2×3 metric cards with a cash/revenue/due legend, low-stock carousel, recent activity, any-date picker.
2. **Quick Sale** — sticky search + barcode field, product list with stock badges, cart drawer, qty stepper + numeric pad, discount affordance, sticky `৳ মোট` footer, payment sheet (Cash / Partial / Credit) with customer attach; optimistic cart.
3. **Products list** — search, category filter, low-stock toggle, sortable table/cards, empty state CTA.
4. **Product form** — Basics / Pricing (with margin preview) / Stock (opening qty + cost, threshold); inline localized Zod errors.
5. **Product detail** — stock hero, valuation, movement timeline, Edit / Adjust / Archive.
6. **Customers list** — segmented `সবার / বাকি আছে`, balance-sorted, search by phone/name.
7. **Customer ledger** — balance hero, running-balance table, Receive payment / Share statement.
8. **Supplier list & ledger** — mirror with payables in amber.
9. **Purchase entry** — supplier picker with payable shown, line grid at cost, payment sheet, WAC-change notice.
10. **Payment entry** — direction-aware, party picker, outstanding shown, allocation chips (oldest-first, overridable), method reference field.
11. **Expenses** — list + FAB, category grid, amount pad, today default.
12. **Reports** — range presets, table + totals row, CSV button, assumptions footnote.
13. **Settings** — business profile, language, stock rules, data export, logout.
14. **Auth screens** — phone-first, password visibility toggle, Bangla error copy.

**Every screen defines:** loading skeleton, empty (CTA + Bangla copy), error (retry + requestId), success toast, offline banner blocking writes. Destructive actions state the exact consequence and require a reason: "বিক্রয় বাতিল করলে স্টক ফিরে যাবে এবং ৳১,৮০০ বাকি বাতিল হবে".

**Low bandwidth:** route-level splitting, font subsetting, server-rendered PDFs, `next/image` 1×, TanStack Query `staleTime: 30s`, optimistic updates limited to cart state.

---

## 10. Folder structure

```
tally-inventory/
├─ src/
│  ├─ app/
│  │  ├─ (auth)/{login,register,forgot-password,reset-password}/page.tsx
│  │  ├─ (app)/layout.tsx
│  │  │  ├─ dashboard/  sales/{page,new,[id]}  purchases/  products/
│  │  │  ├─ customers/  suppliers/  payments/  expenses/  reports/  settings/
│  │  ├─ api/
│  │  │  ├─ auth/{register,login,logout,me,password/…}/route.ts
│  │  │  ├─ businesses/  dashboard/
│  │  │  ├─ products/  categories/  inventory/
│  │  │  ├─ customers/  suppliers/  sales/  purchases/  payments/  expenses/
│  │  │  └─ reports/
│  │  └─ layout.tsx  globals.css  error.tsx  not-found.tsx
│  ├─ server/
│  │  ├─ db/{connect.ts,mongoose.ts}
│  │  ├─ modules/
│  │  │  ├─ auth/       business/     catalog/      inventory/
│  │  │  ├─ parties/    ledger/       sales/        purchases/
│  │  │  ├─ payments/   expenses/     reports/      dashboard/
│  │  ├─ shared/
│  │  │  ├─ money.ts  quantities.ts  businessDate.ts  errors.ts  result.ts
│  │  │  ├─ http/{handler,respond,withAuth,withIdempotency}.ts
│  │  │  ├─ db/{transaction,scopedRepo,counters}.ts
│  │  │  ├─ validation/  ratelimit.ts  audit.ts  logger.ts  env.ts
│  │  └─ models/{idempotencyKey,auditLog,counter}.model.ts
│  ├─ components/{ui,layout,forms,domain}/
│  ├─ lib/{api-client,query-client,format}.ts  hooks/
│  ├─ i18n/{config,request}.ts  messages/{bn,en}.json
│  └─ middleware.ts
├─ tests/{unit,integration,e2e,fixtures}/
├─ scripts/{seed,reconcile,create-indexes}.ts
└─ .env.example  vitest.config.ts  playwright.config.ts  next.config.ts  tailwind.config.ts
```

**Boundaries.** Route handlers ≤ 20 lines (parse → service → respond). Services own transactions and rules, never import React or `next/*` request objects. Repositories are the only place touching Mongoose models. `shared/money.ts` is the only module allowed to divide by 100.

---

## 11. Security & reliability

| Concern | P0 measure |
|---|---|
| Passwords | argon2id (m=19MiB, t=2, p=1), per-user salt, never logged |
| Sessions | Opaque 256-bit token, SHA-256 hashed at rest, `httpOnly; Secure; SameSite=Lax`, 30-day sliding expiry, revocable, TTL index |
| Authz | `requireAuth` + `requireBusiness` on every route; membership checked per request |
| Isolation | Repo-layer mandatory `businessId` filter (lint-enforced), tenant-scoped reference validation, 404 for foreign ids |
| Validation | Zod on all bodies/queries/params, `.strict()` to block mass assignment, explicit PATCH whitelists |
| Mongo injection | Never pass raw client objects into filters, `zObjectId` on all ids, reject `$`-prefixed keys |
| Rate limiting | login 5/15min per IP+phone, register 3/hour per IP, financial POSTs 60/min per user, reset 3/hour |
| CSRF | SameSite=Lax + `Origin` check on mutating requests, JSON-only content type |
| Headers | CSP, X-Frame-Options DENY, HSTS, Referrer-Policy, X-Content-Type-Options |
| Audit | sale/purchase/payment/expense create + void, price change, stock adjustment, archive |
| Errors | Stable codes, user-safe Bangla messages, `requestId`; stack traces server-log only |
| Secrets | `env.ts` Zod-validated at boot; nothing secret in the client bundle |
| Backups | Atlas continuous backup in prod; nightly `mongodump` for staging; restore drill before launch |
| Monitoring | Vercel logs + Sentry; alerts on 5xx rate, transaction aborts, login-failure spikes |
| Portability | Owner-triggered business JSON/CSV export |
| Reconciliation | `scripts/reconcile.ts`: cached balance vs Σ ledger, stock vs Σ movements, paidPaisa vs Σ allocations — CI + ops |

---

## 12. Testing strategy & acceptance criteria

**Stack:** Vitest (unit + integration on a replica-set test DB or `mongodb-memory-server` with replSet) · Playwright (4 critical E2E flows) · `scripts/reconcile.ts` in CI.

**Unit:** `money.ts` parse/format/divide/round · proportional discount residual · WAC across sequential purchases · Asia/Dhaka midnight boundary · oldest-first allocation · unit conversions · Zod schemas.

**Integration scenarios** (product *চিনি*, kg, cost ৳95, sells ৳110, opening 50 kg):

| # | Scenario | Action | Stock | Customer bal. | Cash in | Revenue | COGS |
|---|---|---|---|---|---|---|---|
| 1 | Cash sale | 3 kg @110, paid 330 | 50→47 | 0 | +330 | 330 | 285 |
| 2 | Credit sale | 2 kg @110 to Rahim, 0 paid | 47→45 | +220 | 0 | 220 | 190 |
| 3 | Partial sale | 1 kg @110, paid 50 | 45→44 | +60 | +50 | 110 | 95 |
| 4 | Collect due | Rahim pays 220 | 44 | 220→0 | +220 | 0 | 0 |
| 5 | Purchase on credit | 100 kg @90 from Karim | 44→144 | supplier +9,000 | 0 | 0 | 0 |
| 6 | Supplier payment | Pay Karim 5,000 | 144 | supplier 9,000→4,000 | −5,000 | 0 | 0 |
| 9 | Sales return (P1) | Return 1 kg of #1 | +1 | 0 | −110 | 110→0 | 95→0 |
| 10 | Void sale | Void #1 | →50 | 0 | −330 | 330→0 | 285→0 |
| 11 | Duplicate request | Replay #1 with same key | unchanged | unchanged | unchanged | unchanged | unchanged |
| 12 | Concurrent last unit | Two parallel sales of final 1 kg | one wins, stock 0 | — | one sale | +110 | 95 |
| 13 | Incorrect quantity | qty 0 / −2 / 1.234 | 400 | — | — | — | — |
| 14 | Insufficient stock | Sell 999 kg | 422, nothing posted | — | — | — | — |
| 15 | Business isolation | A reads B's sale/product/customer | 404 ×3 | — | — | — | — |
| 16 | Dashboard calcs | After #1–#6 same day | sums by `businessDate`; cash ≠ revenue asserted | | | | |
| 17 | Overpayment | Pay 300 vs 220 due | 422, no ledger entry | | | | |
| 18 | WAC drift | 100@90 after 44@95 | (44×95 + 100×90)/144 = ৳91.53 | | | | |

**Invariants (always):**
- `customers.balancePaisa == Σ ledgerEntries.amountPaisa` per party.
- `products.stockMilli == Σ stockMovements.qtyMilli` per product.
- `sales.paidPaisa == Σ allocations of non-voided payments targeting the sale`.
- `Σ lineTotalPaisa − discounts == totalPaisa` (no rounding leak).
- No `voided` doc keeps a `posted` payment; no ledger entry is ever updated.
- Every money field is an integer.

**E2E:** register → onboard → add product → cash sale → receipt → dashboard reflects; credit sale → ledger → collect → zero; purchase on credit → payable → pay; wrong password + rate limit.

**Acceptance rule:** every P0 feature has an observable "Done when" in §13.

---

## 13. Phased task breakdown

> S ≤ 0.5d · M = 1–2d · L = 3–5d

### Phase 1 — Setup & architecture (4d)
- **T-001 (M)** Scaffold Next.js 15 App Router + TS strict + Tailwind + shadcn; ESLint/Prettier; aliases.
- **T-002 (S)** `env.ts` Zod-validated env + `.env.example`; rejects non-Atlas `MONGODB_URI` unless `ALLOW_STANDALONE_DB=true`.
- **T-003 (M)** Atlas cluster + least-privilege DB user + IP allowlist docs; `connect.ts` global cache; boot `hello` assertion that `setName` exists (fail fast on standalone); `transaction.ts` with retry.
- **T-004 (M)** `errors.ts`, `respond.ts`, `handler.ts`, `requestId`, error codes; ESLint rule for `businessId` scoping.
- **T-005 (M)** App shell (AppShell/MobileNav/Sidebar), next-intl bootstrap, `bn.json`/`en.json`, ৳ formatter.
- **T-006 (S)** Vitest + Playwright config; CI (typecheck, lint, unit, integration).
- *Done when:* dev boots, `/api/health` pings Mongo, an integration test transacts, CI green.

### Phase 2 — Auth & business setup (6d) — deps 1
- **T-007 (M)** `user`/`session` models, argon2id, session issue/verify/revoke.
- **T-008 (M)** register/login/logout/me, rate limiting, security headers, middleware guard.
- **T-009 (M)** business + membership models, onboarding, settings whitelist.
- **T-010 (M)** password forgot/reset (hashed single-use token, TTL).
- **T-011 (M)** auth UI bilingual with error states.
- *Done when:* Bangla registration lands on empty dashboard; session survives restart; 6 failed logins → 429; all `/api/*` except auth → 401.

### Phase 3 — Shared infrastructure & ledger core (7d) — deps 2
- **T-012 (M)** `money.ts`, `quantities.ts`, `businessDate.ts` + tests.
- **T-013 (M)** `scopedRepo.ts`, `counters.ts`, `audit.ts`.
- **T-014 (M)** `idempotencyKeys` + `withIdempotency` + tests.
- **T-015 (L)** `ledgerEntries` + `ledger.service` (post, reverse, balance, statement window) + tests.
- **T-016 (M)** `stockMovements` + `stock.service` (apply, reverse, adjust, atomic guards) + tests.
- **T-017 (S)** `create-indexes.ts` + CI assertion.
- *Done when:* ledger/stock services pass standalone; `reconcile.ts` detects a corrupted cache.

### Phase 4 — Products & inventory (8d) — deps 3
- **T-018 (M)** `products`, `categories` models + indexes + validators.
- **T-019 (M)** product service: create w/ opening stock, update (no stock), archive, search/filter/paginate.
- **T-020 (M)** stock adjustment endpoint + reason enum + audit.
- **T-021 (M)** products list UI.
- **T-022 (M)** product form UI (RHF + Zod, margin preview).
- **T-023 (M)** product detail + movement timeline.
- **T-024 (S)** product CSV export.
- *Done when:* *চিনি* with 50 kg opening = exactly one `opening` movement, stock 50,000 milli, value ৳4,750; archive hides from sale picker, keeps history.

### Phase 5 — Customers, suppliers & ledgers (7d) — deps 3
- **T-025 (M)** `customers`/`suppliers` models + services + validators (phone normalize, partial unique).
- **T-026 (M)** opening balance (once) + adjustment entries.
- **T-027 (M)** party ledger endpoint + running balance + cache refresh in transaction.
- **T-028 (M)** list + detail/ledger UI bilingual.
- **T-029 (M)** statement (server HTML → PDF) + share link.
- *Done when:* ৳1,200 opening shows as due in list and dues report; second opening POST → 409.

### Phase 6 — Sales, payments & collections (12d) — deps 4, 5
- **T-030 (M)** payment model + allocation service (oldest-first, explicit, overpay guard) + void.
- **T-031 (L)** sale service: pricing, discounts, COGS snapshot, stock decrement, payment, ledger, numbering, one transaction.
- **T-032 (M)** sale void (stock reversal, payment void, ledger reversal, audit).
- **T-033 (L)** Quick Sale UI (picker, cart, qty pad, discounts, payment sheet).
- **T-034 (M)** sale detail + receipt HTML/PDF + void dialog.
- **T-035 (M)** sales list with filters.
- **T-036 (M)** payments list + entry screen (in/out, method, allocations).
- **T-037 (M)** integration tests #1–4, #10–14, #17 + invariants.
- *Done when:* 3-item cash sale in <15s UI time; credit → collect reconciles to zero; void restores stock and zeroes revenue.

### Phase 7 — Purchases & expenses (9d) — deps 6
- **T-038 (L)** purchase service: WAC per line, stock-in, payable, payment, numbering, transaction.
- **T-039 (M)** purchase void at snapshot cost.
- **T-040 (M)** purchase entry + list/detail UI.
- **T-041 (M)** expense model + service + void/same-day edit.
- **T-042 (M)** expense UI.
- **T-043 (M)** tests #5, #6, #18 + WAC/void invariants.
- *Done when:* 100 kg @৳90 moves avg to ৳91.53; payable exactly ৳9,000.

### Phase 8 — Dashboard & reports (9d) — deps 6, 7
- **T-044 (L)** dashboard aggregation + date param + cash/revenue/due separation.
- **T-045 (M)** dashboard UI.
- **T-046 (L)** 10 report services each returning `meta.assumptions`.
- **T-047 (M)** report UI shell (presets, totals, footnotes, empty states).
- **T-048 (M)** CSV export for all reports.
- **T-049 (M)** report/dashboard calculation tests on a seeded fixture.
- *Done when:* every number matches hand-computed expectations on the fixture; CSV opens correctly in Excel with Bangla text.

### Phase 9 — Hardening, E2E, deployment (10d) — deps all
- **T-050 (M)** rate limiting on all mutating routes + load verification.
- **T-051 (M)** audit coverage review + admin-gated audit viewer.
- **T-052 (M)** owner data export + `reconcile.ts` runbook.
- **T-053 (M)** Playwright E2E (4 flows + auth failures).
- **T-054 (M)** a11y + i18n pass (contrast, 48px, Bangla overflow, keyboard).
- **T-055 (M)** Atlas M10 + IP allowlist + backup, Vercel env, domain, Sentry, uptime.
- **T-056 (S)** backup restore drill + runbook.
- **T-057 (M)** seed/demo business + Bangla copy polish.
- *Done when:* production E2E green against Atlas; restore drill succeeded; launch checklist green.

**Critical path:** T-012 → T-015/T-016 → T-030 → T-031 → T-038 → T-044 → T-046 → T-055. T-031 (sale service) and T-015 (ledger service) are highest risk — write their tests before their UIs.

---

## 14. Estimates & risk

| Phase | Dev-days |
|---|---|
| 1 Setup | 4 |
| 2 Auth | 6 |
| 3 Ledger/stock core | 7 |
| 4 Products | 8 |
| 5 Parties | 7 |
| 6 Sales/payments | 12 |
| 7 Purchases/expenses | 9 |
| 8 Dashboard/reports | 9 |
| 9 Hardening/deploy | 10 |
| **P0 subtotal** | **72** |
| Contingency 20% | 14 |
| **Total to launch** | **~86** |
| P1 (staff, returns, drawer, receipts, rollups) | ~34 |

| Risk | Impact | Mitigation |
|---|---|---|
| Partial transaction failures | Critical | one transaction per posting, immutable ledger, reconcile in CI, no Mongoose mutation hooks |
| WAC drift under concurrency | High | atomic `$inc`, avg recompute inside transaction on fresh doc, invariant tests |
| Double-submit on flaky 3G | High | idempotency keys + unique index + replay tests |
| Bangla typography breaking layout | Medium | Noto subset from Phase 1, locale fixtures in Phase 9 |
| Scope creep to double-entry | High | fixed P2 list; journal requests deferred |
| Local dev against standalone MongoDB → transactions throw at runtime | High | Atlas URI by default; boot `hello.setName` assertion; `env.ts` blocks localhost without an explicit override |
| Slow reports as data grows | Medium | `(businessId, businessDate)` compound indexes, aggregation-only, P1 rollups |
| Mongoose + Next bundling | Low | server-only imports, `serverExternalPackages` |
| Non-technical usability | High | Bangla-first copy, 15s sale target, usability test with 3 shop owners |

---

## 15. Launch checklist

- [ ] All P0 acceptance criteria verified in staging.
- [ ] Reconciliation passes on prod data after UAT week.
- [ ] E2E green against production URL + Atlas.
- [ ] Atlas M10+, backups on, IP allowlist, least-privilege user.
- [ ] Vercel env set, secrets rotated, Sentry live.
- [ ] CSP/HSTS verified, `Secure` cookies, login rate limit demonstrated, isolation demo recorded.
- [ ] Backup restore drill succeeded and timed.
- [ ] Bangla + English copy reviewed by a native speaker; ৳ and Bangla numerals correct in PDFs.
- [ ] Receipt/statement PDF opens on Android and shares via WhatsApp.
- [ ] Dashboard p75 < 1.5s on throttled 3G; sale save < 2s.
- [ ] Empty/error/offline states reviewed on a real 5" Android screen.
- [ ] `requestId` visible in error toasts; audit viewer works; runbook written.
- [ ] 3 pilot shops onboarded with demo data; feedback triaged into P1.

---

## 16. Future roadmap

1. **P1 hardening (months 2–3):** staff roles, item-level returns, cash-drawer shifts, daily rollups, thermal receipts, WhatsApp statement share, CSV import, recurring expenses.
2. **P2 growth:** multi-warehouse + transfers, PO → GRN, credit limits & aging, supplier advances, barcode hardware, offline-first with conflict resolution, MFS reconciliation import, multi-currency.
3. **P3 platform:** double-entry export (Tally/QuickBooks), VAT invoices, payroll, e-commerce/Facebook order intake, POS hardware, AI forecasting, subscription billing.

Any roadmap item that would break `ledgerEntries` immutability or the cash-vs-revenue separation must be redesigned, not bolted on.