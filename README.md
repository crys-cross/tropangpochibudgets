# Tropang Pochi

Shared bills for private groups of friends, with Pochi the capybara as the guide. Members request a split,
record what they paid, and track requests under **Active**, **Overdue**, **Paid**, or **Cancelled**.

This app keeps a shared record of payments. It doesn't move money or check that a payment really
happened. See `ARCHITECTURE.md` for the full design. This README covers running and operating
the app.

## Groups

- The gold plate beside Pochi names the current group. Tap it to switch groups, make one, invite, leave or disable.
- The creator invites people by typing their exact login name. New accounts start with no group, so
  invite them after running `user:provision`.
- Left and disabled groups move to **Past groups**, where their history can still be read.

## Requesting and recording payments

- **Request Pay:** Split a bill evenly or assign custom amounts. When delegation is enabled,
  use **Request on behalf of** to choose another active member. Check **Payable to** before
  submitting. Cards show the requester (who receives payment). For delegated requests, details
  also show who entered the request. Only that person can edit or cancel it while it's open.
- **Edit:** Open the request and choose **Edit** beside **Cancel request**. Before the first
  payment you can change the bill and shares. After a partial payment only the name and
  description can change. Paid and cancelled requests are read-only. Saving keeps the same
  link, original posted date and payment history.
- **Dashboard:** To see requests due in a month, enter its first and last dates under **Due between** and leave **Everyone** and
  **ALL** selected. The summary counts matches across all status tabs. If the current tab
  has none, use the links to the tabs with matches. Clear filter to reset the search.
  Choose a member to see requests payable to
  them (**REQUESTED**), their own shares (**TO PAY**), or both (**ALL**). On Active and
  Overdue, a settled share drops out of TO PAY even if others still owe. Paid and Cancelled
  keep historical shares.
- **Filtered totals:** See outstanding amounts, payments, or cancelled balances across all
  matching pages of the selected tab. Cancelled amounts are no longer owed. With a member
  selected, totals add both directions rather than subtracting one from the other. Without
  a member, totals are grouped by requester.
- **Post Pay:** Each share lists the bill and requester. Open **Details** to review the bill
  without losing your selections or amounts. Record full or partial payments for one or more
  shares at once. Switch to **Pay as other** to record for another member of the group.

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
| `npm run tour:render` | Film Pochi's tour again from a local demo app. Steps are at the top of `scripts/tour/render.mjs`. Needs Chrome and ffmpeg. |
| `node screenshot.mjs <url> [label]` | Capture phone, tablet and desktop widths to `temporary screenshots/` using the system Chrome |

## Configuration

Copy `.env.example`. Production needs:

- `DATABASE_URL`: managed PostgreSQL. Connect as the limited role from `ops/runtime-role.sql`.
- `APP_ORIGIN`: the exact public origin. Every POST must carry this `Origin`.
- `APP_TIMEZONE`, default `Asia/Manila`, and `APP_CURRENCY`, default `PHP`. Both defaults come from
  the architecture doc and **are not confirmed yet**. Changing the timezone later changes which
  requests count as overdue.
- `TRUST_PROXY=true`: set only behind a proxy that overwrites `X-Forwarded-For`.
  Not needed on Netlify, where login limits use the visitor address Netlify provides.
- Optional: `ARGON2_MEMORY_KIB` and `ARGON2_TIME_COST`, to raise the hashing cost above the
  19 MiB / 2-iteration baseline once you've benchmarked your server.
- `ENABLE_DELEGATED_REQUESTS` (default `false`): set to `true` to let members create requests
  payable to another active member. Self-requests work with either setting.

## Upgrading an existing installation

**Apply migrations through `006_groups.sql` before serving the new code**, even
with delegation turned off. Then deploy straight away: the older version can't post or pay on
the updated database, and it ignores groups, so don't roll back to it. Migration 006 needs an active `kuyang`
account to own the first group. A local database can name another one:
`npm run db:migrate -- --local-creator-login=<name>`. Existing requests and shares start at version zero.

1. Back up the database and run `npm run db:migrate` with migration privileges.
2. Deploy with `ENABLE_DELEGATED_REQUESTS=false`. Check that existing cards, details and
   filtered balances show the correct requester on every instance.
3. To allow delegation, set `ENABLE_DELEGATED_REQUESTS=true` and restart or redeploy as needed.
   Verify that a delegated request shows the recipient under **Requested by** and the person
   who submitted it under **Entered by**.

To stop new delegated requests, set the flag back to `false` and restart or redeploy. Keep
the migrations and the updated code in place so existing requests still show the right recipient.

## How it maps to ARCHITECTURE.md

- **Money** is integer centavos everywhere: `BIGINT` in SQL, `BigInt` in TypeScript, and decimal
  strings in JSON. Input with too many decimals is rejected, never rounded. Even splits give the
  extra centavo by UUID order, using the same code (`src/shared/split.ts`) in the preview and on
  the server.
- **Status** is never stored. The `request_balances` view and the `pay_status()` SQL function
  derive Active, Overdue, Paid and Cancelled using the business date in `APP_TIMEZONE` and
  any cancellation record. The dashboard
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
  - A composite foreign key ties every payment to the share's owner, and a trigger only accepts
    a current member of the group as the recorder.
- **Auth**:
  - Passwords are hashed with Argon2id; unknown accounts go through a dummy verify so timing
    matches.
  - The session cookie holds an opaque token (`__Host-session` in production). Only its SHA-256
    is stored. Sessions expire after 7 days, or 24 hours idle.
  - A session-bound CSRF token is required on every write, plus an exact `Origin` check.
  - Login, password change and writes are rate-limited through the database.
  - Every page gets a nonce-based CSP.

## Pochi's page changes

Each navigation closes a grid of tiles, Pochi performs a routine for the destination, then
the tiles open on the new page. The logic is in `src/components/transition/`.

| Move | Routine |
| --- | --- |
| Log in or set password → dashboard | **Drop-in.** Pochi lands from the sky and his hat coin glints. Iris close and open. |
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

- No deletion of requests or changes to recorded payments. Cancellation preserves payment history.
- No notifications, receipts, or self-service password recovery.
- No removing a member from a group. They leave, or the group is disabled.

Before real use, confirm the currency and timezone, decide whether recorded payments without a
correction flow are enough, and set up backups and restore drills on the production database.
