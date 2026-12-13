# Tropang Pochi

Shared bills for one private group, with Pochi the capybara as the guide. Members request a split,
record what they paid, and see every request under **Active**, **Overdue**, or **Paid**.

This app keeps a shared record of payments. It doesn't move money or check that a payment really
happened. See `ARCHITECTURE.md` for the full design. This README covers running and operating
the app.

## Run it locally

Requirements: Node 22.12+ on Linux or macOS. No system PostgreSQL or Docker needed.

```bash
npm install
npm run db:start        # real PostgreSQL via embedded-postgres; writes .env.local on first run (keep running)
npm run db:migrate      # in another terminal
npm run user:provision -- --login mika --name "Mika"   # prompts for the initial password (hidden)
npm run dev             # http://localhost:3000
```

`node serve.mjs` does both `db:start` and `dev` in one go, matching the CLAUDE.md workflow.

To get sample data for a local demo on an empty database, run `npm run demo:seed`. It prints six
member logins with random passwords **once** to your terminal. Add `-- --skip-password-change`
to skip the first-login password change while you're testing.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server (port 3000) |
| `npm test` | Unit tests plus integration tests against `TEST_DATABASE_URL`. That database is wiped. |
| `npm run typecheck` | TypeScript, no emit |
| `npm run db:start` | Local embedded PostgreSQL on 127.0.0.1:54329 (dev only) |
| `npm run db:migrate` | Apply `migrations/*.sql` in order, tracked in `schema_migrations` |
| `npm run user:provision -- --login <name> --name "<Display>"` | Create an account. Password via hidden prompt or piped stdin, never argv. |
| `npm run user:reset-password -- --login <name>` | New temporary password, forced change, every session revoked |
| `npm run user:deactivate -- --login <name> [--reactivate]` | Block access and revoke sessions. Payment history is kept. |
| `node screenshot.mjs <url> [label]` | Screenshot to `temporary screenshots/` using the system Chrome |

## Configuration

Copy `.env.example`. Production needs:

- `DATABASE_URL`: managed PostgreSQL. Connect as the limited role from `ops/runtime-role.sql`.
- `APP_ORIGIN`: the exact public origin. Every POST must carry this `Origin`.
- `APP_TIMEZONE`, default `Asia/Manila`, and `APP_CURRENCY`, default `PHP`. Both defaults come from
  the architecture doc and **are not confirmed yet**. Changing the timezone later changes which
  requests count as overdue.
- `TRUST_PROXY=true`: set only behind a proxy that overwrites `X-Forwarded-For`.
- Optional: `ARGON2_MEMORY_KIB` and `ARGON2_TIME_COST`, to raise the hashing cost above the
  19 MiB / 2-iteration baseline once you've benchmarked your server.

## How it maps to ARCHITECTURE.md

- **Money** is integer centavos everywhere: `BIGINT` in SQL, `BigInt` in TypeScript, and decimal
  strings in JSON. Input with too many decimals is rejected, never rounded. Even splits give the
  extra centavo by UUID order, using the same code (`src/shared/split.ts`) in the preview and on
  the server.
- **Status** is never stored. The `request_balances` view and the `pay_status()` SQL function
  define Active, Overdue and Paid once, using the business date in `APP_TIMEZONE`. The dashboard
  tabs, the counts, the detail page and POST PAY eligibility all read from them. There is no
  midnight job. Open pages also refetch on focus, every 60 seconds, and at the next local
  midnight.
- **Writes**:
  - Creating a request and recording a payment are single transactions with idempotency keys.
  - Payments lock the request row, then the allocation row.
  - A retried key replays the original result. Reusing a key with different input returns `409`.
- **Database guards**:
  - Triggers reject every `UPDATE` and `DELETE` on financial tables.
  - Deferred constraint triggers re-check that allocations sum to the total and that payments
    never exceed a share.
  - A composite foreign key ensures a payer can only pay their own allocation.
- **Auth**:
  - Passwords are hashed with Argon2id; unknown accounts go through a dummy verify so timing
    matches.
  - The session cookie holds an opaque token (`__Host-session` in production). Only its SHA-256
    is stored. Sessions expire after 7 days, or 24 hours idle.
  - A session-bound CSRF token is required on every write, plus an exact `Origin` check.
  - Login, password change and writes are rate-limited through the database.
  - Every page gets a nonce-based CSP.

## Pochi's page changes

Each navigation closes a grid of pixel tiles, Pochi performs a routine for the destination, then
the tiles open on the new page. The logic is in `src/components/transition/`.

| Move | Routine |
| --- | --- |
| Log in or set password → dashboard | **Drop-in.** Pochi lands from the sky and the coin pops off his head. Iris close and open. |
| Dashboard → Request pay / Post pay | **Run left.** Pochi hops across collecting coins. The tile wave follows him. |
| Any page → dashboard | **Run right.** The same run, mirrored. |
| Open pay details | **Peek.** Pochi pops up from below and looks around. Checker dissolve. |
| Log out | **Snooze.** Pochi dozes off with drifting Z's. Blinds fall row by row. |
| Browser back/forward | A quick reveal |

Animations are on by default. The **Animations** switch in the top bar, also on the login
screen, turns them off per browser. Off means calm mode: a short fade with Pochi standing still. Inside
pages, Pochi hops when you switch tabs or when custom shares add up, shakes on errors, and cheers
when a payment is recorded.

## Not included yet

These follow the architecture's out-of-scope list:

- No edits, deletions or reversals of requests and payments. The person who posted a request can
  cancel it while it's still open; payments already recorded stay in its history.
- No notifications, receipts, or self-service password recovery.
- No multiple groups.

Before real use, confirm the currency and timezone, decide whether immutable entries without a
correction flow are enough, and set up backups and restore drills on the production database.
