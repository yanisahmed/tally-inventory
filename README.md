# Tally Hisab — ledger & inventory for small shops

Mobile-first bookkeeping and stock tracking for retail shops, wholesalers and
local merchants in Bangladesh. Customer dues (বাকি হিসাব), supplier payables,
daily sales, expenses, stock and an estimated profit — in one app.

Full product and technical plan: [`docs/PLAN.md`](docs/PLAN.md).

## Status

Phase 1 (foundation) and Phase 2 (auth & business setup) are in place.

Phase 1 — foundation:

- Next.js 16 App Router, TypeScript strict, Tailwind v4
- Bilingual UI (বাংলা / English) via `next-intl`; Bangla numerals supported
- Exact money (integer poisa) and quantity (milli-unit) primitives, fully tested
- Business-date handling pinned to `Asia/Dhaka`
- MongoDB connection with a replica-set assertion and a transactional helper
- Structured errors, JSON logging, request ids, strict `Content-Type` (CSRF)
- Health endpoint that reports replica-set status

Phase 2 — auth & business setup:

- Phone + password auth (argon2id), opaque hashed sessions, revocable logout
- Business onboarding: signup creates user, business and owner membership in
  one transaction
- Password reset with single-use, short-lived tokens; all sessions are revoked
  on reset
- Rate limiting on login, register and password reset (Upstash Redis, with an
  in-memory fallback for local dev)
- Page guard + security headers (CSP, HSTS, frame denial) via `proxy.ts`
- Bilingual login / register / forgot / reset screens and an empty dashboard

Business modules (products, sales, purchases, payments, reports) come next.

## Requirements

- Node.js >= 20.9 (developed on 22.12)
- A MongoDB **replica set**. Atlas clusters are replica sets. A standalone
  `mongod` cannot run multi-document transactions, so financial writes would
  fail at runtime.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000 and check http://localhost:3000/api/health — it
should report `"detail": "replicaSet=..."` and `transactions.ok: true`.

### Local database option (no Atlas)

Run a separate replica-set instance so your default MongoDB service is left
untouched:

```bash
mkdir -p .devdb/data
mongod --replSet rs0 --port 27018 --dbpath .devdb/data --bind_ip 127.0.0.1

# once, in another shell:
mongosh --port 27018 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27018"}]})'
```

Then set:

```bash
MONGODB_URI="mongodb://127.0.0.1:27018/?replicaSet=rs0&directConnection=true"
ALLOW_STANDALONE_DB="true"
```

## Deploying to Vercel with MongoDB Atlas

1. **Create the Atlas cluster.** M0 is fine to start; M10+ is recommended for
   production because it includes continuous backups.
2. **Create a least-privilege database user** (`readWrite` on the app database
   only, not `atlasAdmin`).
3. **Allow network access.**
   - Vercel deployments do not use static egress IPs on the Hobby plan, so add
     `0.0.0.0/0` and rely on the scoped database user plus strong credentials.
   - On paid plans, use the Vercel secure-compute IP ranges instead.
4. **Copy the connection string** and use the `mongodb+srv://` form:

   ```
   MONGODB_URI="mongodb+srv://USER:PASS@cluster.mongodb.net/?retryWrites=true&w=majority"
   MONGODB_DB_NAME="tally"
   ```

5. **Generate a session secret:**

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

6. **Set environment variables in Vercel** for *both* Preview and Production:
   `MONGODB_URI`, `MONGODB_DB_NAME`, `SESSION_SECRET`, `APP_URL`,
   `DEFAULT_TIMEZONE`, `MAX_BACKDATE_DAYS`. Leave `ALLOW_STANDALONE_DB` unset.

   Use a **separate database name for Preview** (e.g. `tally_preview`) so
   preview deployments never write into production data.

7. **Deploy**, then hit `/api/health` on the deployed URL. A healthy response
   confirms the cluster is reachable *and* is a replica set.

8. **Create indexes** once against the deployed database:

   ```bash
   MONGODB_URI="<atlas uri>" MONGODB_DB_NAME="tally" npm run db:indexes
   ```

   Index creation is not automatic (`autoIndex` is off in production), so this
   step is required after the first deploy and whenever an index changes.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run typecheck` | Generate route types, then type-check |
| `npm run lint` | ESLint |
| `npm test` | Unit + integration tests (needs a replica-set database) |
| `npm run verify` | Typecheck, lint and test in one go |
| `npm run db:indexes` | Create declared indexes and verify unique constraints |

## Architecture notes

- **Money is integer poisa**, quantities are **integer milli-units**. No floats
  on the financial path. `src/server/shared/money.ts` is the only module that
  divides by 100, and only for display.
- **Every financial write runs in one transaction** (`withTransaction`), so a
  sale, its stock movements, its payment and its ledger entries either all
  land or none do.
- **Business dates are strings** (`YYYY-MM-DD`) resolved in the business
  timezone. A 00:30 sale in Dhaka belongs to that Dhaka day.
- **A sale is never cash by itself.** Cash only moves when a payment document
  is written. This keeps revenue, cash and receivables separate.
- Route handlers stay thin; business rules live in service modules under
  `src/server/modules` (added in later phases).

## Project layout

```
src/
  app/            routes, layout, API route handlers
  components/     UI (added per phase)
  i18n/           locale resolution
  messages/       bn.json, en.json
  server/
    db/           connection, transactions
    shared/       money, quantities, businessDate, errors, http, env, logging
tests/
  unit/           pure logic
  integration/    database behaviour
scripts/          index creation, seeding, reconciliation
docs/PLAN.md      full product and technical plan
```