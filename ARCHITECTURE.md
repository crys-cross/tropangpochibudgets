# Tropang Pochi Architecture

How the app works today, and why. To run or upgrade it, see `README.md`. To host it, see `SUPABASE_NETLIFY_SETUP.md`. For its look, see `DESIGN.md`.

| Sections | Use for a similar app |
| --- | --- |
| §2, §4, §6, §7, §9, §10 | General patterns: stack, login, money, dates, safe writes, security. Copy and adapt. |
| §1, §3, §5, §8 | Specific to shared bills. Replace with your own features, tables and endpoints. |
| §11 | Build order and checklist for the next app. |

Exact columns live in `migrations/`, response types in `src/shared/dto.ts`, input rules in `src/server/validation.ts`. When one of those changes a rule here, update this file too. Code comments link to section numbers here, so keep them stable; that's why §5 skips to 5.6.

## 1. Product rules

One private group splits bills and records who has paid. **The app records payments; it never moves or verifies money.**

| Term | Meaning |
| --- | --- |
| Request | A bill with a name, description, due date, total and shares |
| Creator | Who entered the request. Only they can edit or cancel it. |
| Requester | Who gets paid. The creator, unless they entered it for someone else (delegation). |
| Share (allocation) | What one participant owes on a request |
| Payment | An immutable record that a participant paid some of their own share |

- The owner creates every account. There is no public signup.
- Every member can see every request, share and payment. Separate private groups would need membership checks on every query.
- Creators and requesters owe nothing unless they are also given a share.
- Payments count immediately, with no approval. Partial payments are allowed; overpayments are not.
- A request is Paid only when every share is settled.
- Past due dates are allowed; those requests start as Overdue. Overdue requests can still be paid.

**Not included:** payment processing, receipts, approvals, notifications, recurring bills, refunds, payment corrections, request deletion, self-service password recovery, multiple groups or currencies.

**Not yet confirmed by the owner:** PHP and `Asia/Manila` as defaults, and whether having no way to correct a payment is acceptable. Any correction feature should append a reversal, never edit a payment.

## 2. Stack and layout

Next.js (App Router), React and TypeScript; PostgreSQL through `pg` with plain SQL; Zod for input; Argon2id for passwords; Vitest for tests. There is no ORM, auth service, Redis, queue or scheduled job.

```text
Browser → API route (session, CSRF, rate limit, input) → service (permissions, transaction) → PostgreSQL
Browser → page (session) → the same services for its first data
```

| Path | Responsibility |
| --- | --- |
| `src/app/` | Pages load their first data on the server; `api/` holds thin route handlers |
| `src/server/services/` | Business rules, permissions, SQL and transactions |
| `src/server/auth/` | Passwords, sessions, cookies, CSRF and page/API guards |
| `src/server/` | Config, database, errors, cursors, rate limits, validation |
| `src/shared/` | Money, split and date helpers, and response types, used by browser and server |
| `src/lib/` | Browser API client, live refresh, settings |
| `src/proxy.ts` | Content Security Policy for each page |
| `public/pochi/` | Artwork the app loads, made from `brand_assets/` by `brand_assets/source/optimize.mjs` |
| `migrations/`, `scripts/`, `ops/` | Schema, owner commands, production database role |

The server decides identity, balances and status. The browser may preview them, using the same shared code, but the server always recalculates.

## 3. Pages

All pages except login need a session. Accounts with a temporary password can only reach `/change-password`.

| Page | Behavior that matters |
| --- | --- |
| `/login` | One generic error for every failed login. `next` accepts only a path within the app. |
| `/` | Greeting, what you owe, and four tabs. `?tab=` holds the tab; invalid values mean Active. |
| `/request-pay` | Even or custom split with a live preview. A failed submit keeps the form. |
| `/requests/:id` | Shares, payment history, and Edit/Cancel for the creator while open |
| `/post-pay` | Pay one or more of your own open shares in one all-or-nothing batch |

### 3.1 Tabs

| Tab | Order (ties broken by ID) |
| --- | --- |
| Active, Overdue | Earliest due date first |
| Paid | Newest posted first, not newest completed |
| Cancelled | Newest cancellation first |

### 3.2 Dashboard filter

Narrows cards and counts by due date (inclusive, either end optional), member and direction. It does not affect "what you owe" or Post Pay. It is remembered per member in session storage.

| Direction | With a member selected | With Everyone |
| --- | --- | --- |
| `requested` | They are the requester | All requests, totals by requester |
| `to-pay` | They have an unpaid share, or any share on Paid/Cancelled | All requests, totals by payer |
| `all` | Either, each request once | All requests, totals by requester |

Totals cover every page of the selected tab. They add shares rather than bill totals, using paid amounts on Paid and remaining amounts elsewhere. Money in and money out are added, not netted. A share someone owes to themselves counts once.

### 3.3 Post Pay

- Each selected share starts at its full remaining amount. Shows **Total you owe**, **Paying now** and **Left after**.
- The total covers all open shares, even though the list shows only the 50 most urgent.
- If a balance changed, nothing is recorded: the page refreshes, explains, and asks for another review.

## 4. Accounts and login

### 4.1 Accounts and passwords

- Owner scripts create, reset and deactivate accounts. Passwords come from a hidden prompt, piped input or a generator, never a command argument.
- Login names are trimmed and lowercased: 3–64 of `a-z 0-9 . _ -`. Passwords are never trimmed or altered.
- Argon2id with at least 19 MiB, 2 iterations and parallelism 1. Environment variables can only raise the cost.
- Temporary passwords need 15–256 characters and must be changed at first login. Members' own need 8–256.
- Resetting or deactivating revokes every session. Deactivated members keep their history but can't be added to new requests.

### 4.2 Login

1. Check `Origin` and the pre-login CSRF token, then rate limits.
2. Verify the password. Unknown names verify against a dummy hash, so timing doesn't reveal which accounts exist.
3. Create a random 32-byte token. The cookie holds the token; the database holds only its SHA-256.

A fast hash is fine for random tokens, never for passwords.

### 4.3 Sessions

| | Default | Keep me signed in |
| --- | --- | --- |
| Expires after | 7 days | 30 days |
| Expires when idle | 24 hours | 14 days |
| Cookie | Until the browser closes | 30 days |

- The session cookie is `HttpOnly`, `SameSite=Lax`, and in production `Secure` with a `__Host-` prefix.
- Every request checks both expiries and that the account is active. `last_seen_at` updates at most every 5 minutes.
- Changing a password revokes all sessions and issues a new one that keeps the "Keep me signed in" choice.

### 4.4 Permissions and CSRF

| Action | Who |
| --- | --- |
| View requests, shares, history and member names | Any active member |
| Create a request | Any active member; for someone else only when `ENABLE_DELEGATED_REQUESTS=true` |
| Edit or cancel a request | Its creator, while Active or Overdue |
| Record a payment | The share's owner |
| Manage accounts | The owner, through scripts |

Every write needs an exact `Origin` match and an `X-CSRF-Token` tied to the session. Login uses a separate short-lived token. User IDs for the creator and payer always come from the session, never the request body.

## 5. Data

**Bills, shares, payments, edits and cancellations are append-only. Balances and status are calculated, never stored.** This prevents stored totals from disagreeing with the payments behind them.

| Table | Purpose and key rules |
| --- | --- |
| `users` | Accounts. Unique normalized `login_name`. |
| `sessions` | Token and CSRF hashes, expiry times |
| `rate_limit_buckets` | Limits shared by every app instance |
| `pay_requests` | The original bill. Unique `(created_by, creation_key)`. Empty `requester_id` means the creator. |
| `request_allocations` | Shares. One per member per request version. |
| `payments` | Payments. Unique `(payer_user_id, idempotency_key)`. |
| `request_cancellations` | At most one per request (§5.8) |
| `request_revisions` | One full snapshot per edit (§5.9) |

IDs are UUIDs. Foreign keys block deleting a member or request that has history.

### 5.6 Database guards

The service enforces every rule, and the database repeats the important ones in case other code writes to it:

- Triggers reject any `UPDATE` or `DELETE` on financial tables.
- Checks at commit: shares add up to the total, and payments never exceed a share.
- A foreign key on `(allocation_id, payer_user_id)` makes paying someone else's share impossible.
- Triggers block payments on cancelled requests or replaced shares, and invalid cancellations or edits.

### 5.7 Views

| View or function | Provides |
| --- | --- |
| `current_requests` | Each request with its latest edit applied |
| `allocation_balances` | Paid and remaining for each current share |
| `request_balances` | Totals, settled count, cancellation |
| `pay_status()` | The status rule (§7.2) |

Payments are summed per share **before** joining to requests, so joins can't count money twice.

### 5.8 Cancelling

Adds one row and changes nothing else; earlier payments stay in the history. Paid requests can't be cancelled. Cancelling twice is harmless.

### 5.9 Editing

- Before any payment, everything can change except the currency. After one, only the name and description can.
- The ID, link, creator and posting date never change.
- A financial edit creates a new set of shares. A text edit keeps the current ones.
- The client sends the `revision` and `paidMinor` it started from. If either changed, the edit fails with `STALE_REQUEST` instead of overwriting.

## 6. Money

- Store whole minor units (₱100.00 = `10000`): `BIGINT` in SQL, `BigInt` in TypeScript, strings in JSON. Never use floating point.
- Reject extra decimal places; never round. The maximum amount is `10000000000` minor units (₱100,000,000.00).
- Each request keeps the currency it was created with. Changing `APP_CURRENCY` does not convert anything.

**Even split:** everyone gets `total div N`, and the first `total mod N` people, sorted by user ID, get one extra unit. ₱100.00 among three is 33.34 + 33.33 + 33.33. A total too small to give everyone one unit is rejected.

**Custom split:** every share is positive and they add up exactly to the total.

**Balances:** `remaining = share − sum of its payments`. A payment must be above zero and at most the remaining amount. Excess is rejected, never reduced to fit.

## 7. Dates and status

### 7.1 Dates

- A due date is a calendar date: SQL `DATE`, `YYYY-MM-DD` in JSON. Never convert it through a timezone or a JavaScript `Date` in local time.
- Events are instants: `TIMESTAMPTZ`, UTC in JSON, shown in `APP_TIMEZONE`.
- "Today" is the database clock in `APP_TIMEZONE`, never the device's clock.

### 7.2 Status

First match wins:

1. Cancelled → **Cancelled**
2. Every share settled → **Paid**
3. Due before today → **Overdue**
4. Otherwise → **Active** (including due today)

Because status is calculated on every read, no midnight job is needed. Changing `APP_TIMEZONE` can change which requests are overdue.

### 7.3 Keeping pages current

Open pages refetch on focus, every 60 seconds while visible, and just after midnight in the app timezone. Midnight is calculated from the calendar, not by adding 24 hours, so daylight-saving changes work.

## 8. API

Same-origin JSON. Writes need the CSRF token (§4.4). **Key** means an `Idempotency-Key` header with a UUID is required (§9).

| Endpoint | Purpose | Key |
| --- | --- | --- |
| `GET /api/auth/csrf` | Pre-login CSRF token | |
| `POST /api/auth/login`, `/logout`, `/change-password` | Session management | |
| `GET /api/me` | Current member and display settings | |
| `GET /api/users` | Active members' IDs and names; `q` searches | |
| `GET /api/requests` | Dashboard: `tab`, `from`, `to`, `user`, `direction` | |
| `POST /api/requests` | Create a request | Yes |
| `GET /api/requests/:id` | Details and history (`historyCursor`) | |
| `PATCH /api/requests/:id` | Edit: `{ revision, paidMinor, changes }` | |
| `POST /api/requests/:id/cancel` | Cancel | |
| `GET /api/payable-requests` | Your open shares and total owed | |
| `POST /api/payments/batch` | Pay 1–50 of your shares; used by Post Pay | Yes |
| `POST /api/allocations/:id/payments` | Pay one share; kept for compatibility | Yes |

```jsonc
// POST /api/requests. Omit requesterId when the creator gets paid.
{ "payName": "Dinner", "description": "", "dueDate": "2026-11-15", "totalAmountMinor": "10000",
  "splitMode": "even", "participantIds": ["<uuid>", "<uuid>"] }
// Custom split: replace the last line with
//   "splitMode": "custom", "allocations": [{ "userId": "<uuid>", "amountMinor": "10000" }]

// POST /api/payments/batch
{ "items": [{ "allocationId": "<uuid>", "amountMinor": "2500" }] }
```

**Paging:** lists return `nextCursor` (default 20 items, 50 for members, maximum 100). A cursor works only with the tab and filter it came from. Cards, counts and totals in one response come from one database snapshot.

**Errors:** `{ "error": { "code", "message", "fields"? } }`

| Status | Meaning |
| --- | --- |
| 400 | Bad JSON, filter, cursor or missing key |
| 401 | Not logged in, session ended, or login failed |
| 403 | Not allowed, failed CSRF check, or password change required |
| 404 / 413 | Not found / body over 32 KB |
| 409 | Conflict: balance changed, already settled, cancelled, edited, or key reused |
| 422 | Invalid input |
| 429 | Rate limited; includes `Retry-After` |
| 500 | Unexpected; returns a reference ID that matches the server log |

## 9. Safe writes

Two problems to prevent: a retry recording something twice, and two people changing the same bill at once.

**Idempotency keys** solve the first. The browser creates one UUID per intended submission and sends it with the request:

- Same key, same input: return the original result (`200` instead of `201`).
- Same key, different input: `409 IDEMPOTENCY_KEY_REUSED`. A SHA-256 of the input detects this.
- After a network error or 5xx, retry with the **same** key. For Post Pay, any change to the selection or amounts makes a new one.

**Row locks** solve the second. Payments, edits and cancellations all lock the `pay_requests` row first, so they take turns.

### 9.1 Creating a request

In one transaction: return the original if the key was used → check delegation → lock members in ID order and check they are active → insert the request and shares.

### 9.2 Recording a payment

1. Find the share's request and lock the request row, then the share.
2. Reject replaced shares (`STALE_SHARE`) and other people's shares.
3. **Check the key before the balance**, so retrying a final payment returns it instead of "already settled".
4. Reject if cancelled, settled, or more than the remaining amount.
5. Insert, then read the new balances before committing.

If two identical submissions race, the unique key stops the second. It rolls back, then reads the winner in a **new** transaction, because PostgreSQL won't run more queries in a failed one.

### 9.3 Recording a batch

The same steps for every item, in one transaction. One bad item rejects the whole batch.

- Lock all requests in ID order, then all shares in ID order. A consistent order prevents deadlocks between overlapping batches.
- Each payment's key is derived from the batch key and share ID, and every row stores the whole batch's hash.

## 10. Security and operations

- **Headers:** a Content Security Policy with a new nonce per page, HSTS in production, and no framing. Pages and API responses are never cached.
- **Rate limits:**

  | Action | Limit |
  | --- | --- |
  | Login | Per 15 minutes: 60 per IP, 30 per name, 8 per IP and name |
  | Password change | 10 per 15 minutes |
  | Bill and payment writes | 60 per minute per member |

- **Database role:** production connects as `pochi_app` (`ops/runtime-role.sql`), which can add financial records but not change them. Migrations and account scripts use the owner connection. New tables need new grants and row-level security policies.
- **Migrations:** numbered SQL files, each run once in its own transaction. Never edit one that has been applied; add another.
- **Delegation flag:** turning it off stops new delegated requests. Existing ones still show the right requester.

### Known gaps

- **Shared login limit: fixed in code, not yet confirmed on the live site.** Login limits now use the visitor address Netlify provides (`getContext().ip`), which visitors can't set with a header. If no trusted address is available, everyone shares one limit again: 60 attempts in 15 minutes block new logins for the whole group.
- Expired sessions stop working but are never deleted: `purgeExpiredSessions()` exists and nothing calls it. Old rate-limit rows also stay.
- Automated tests cover money, dates, services, login limits, concurrency and database guards. They don't cover API routes, CSRF, successful logins or the UI.
- Backups and test restores must be set up with the database host.

### Suggested fixes

| Gap | Urgency | Day-to-day effect | Fix |
| --- | --- | --- | --- |
| Backups | **High:** before recording real bills | None until data is lost, then possibly permanent | Turn on host backups and test one restore |
| Shared login limit | **High:** before sharing a public link | None normally. If the fix doesn't work live, one person can block new logins. | Deploy, then confirm it with the steps below |
| Missing tests | **Medium:** before changing login or API code | None; bugs there are easier to miss | Test login, CSRF and one full create-and-pay flow first |
| Old rows not deleted | **Low:** when convenient | None; the tables grow slowly | Delete expired sessions and old rate-limit rows occasionally, such as after a login |

**Confirming the login limit on Netlify:** log in once on Wi-Fi and once on mobile data, then run this in the Supabase SQL Editor:

```sql
SELECT bucket_key, hits, window_start FROM rate_limit_buckets
WHERE bucket_key LIKE 'login:ip:%' ORDER BY window_start DESC;
```

It works if there are two new rows, each showing that connection's public IP address. If a new row says `direct`, or both logins share one address, it doesn't. Once confirmed, mark the gap as fixed and remove it from this section.

Even with separate IPs, 30 attempts on one login name still block that member for up to 15 minutes. That is the cost of slowing password guessing from many addresses.

## 11. Building a similar app

Build in this order, so each step rests on a tested one:

1. **Decide** currency, timezone, who sees what, and how mistakes get corrected.
2. **Foundation:** config, database helper, migrations, error format, money and date helpers with unit tests.
3. **Accounts:** owner scripts, login, sessions, CSRF, rate limits.
4. **Data:** append-only tables, calculated views, database guards.
5. **Writes:** services with keys and locks, plus tests that run them concurrently.
6. **Reads:** lists, filters, cursors, details.
7. **Screens**, then security headers, the limited database role, backups and deployment.

**Reuse almost as is:** `src/server/{db,http,cursor,rate-limit}.ts`, `src/server/auth/`, `src/shared/{money,dates}.ts`, `src/lib/{api,useLiveRefresh}.ts`, `src/proxy.ts`, and the account and migration scripts. Rename the `pochi` cookies and database role.

**Do differently:** design payment corrections, editing and cancellation into the first schema. Editing and cancellation were added here in later migrations, and editing meant versioning the shares.
