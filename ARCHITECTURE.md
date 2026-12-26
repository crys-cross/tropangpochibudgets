# Payment Tracking Webapp Architecture

> Status: proposed architecture, not an implemented application.
> Scope: login, shared payment requests, self-recorded settlements, and active/overdue/paid dashboards.

## 1. Purpose and product decisions

The app gives a group one place to list amounts owed, record payments, and distinguish upcoming obligations from overdue and fully paid requests.

### Confirmed requirements

- The owner provides each user's login name, initial password, and display name. No public registration.
- After login, the main page greets the user with **Hi, <name>**.
- Main actions are **REQUEST PAY** and **POST PAY**, each opening a separate page.
- The dashboard displays PAY DETAIL cards under **Active**, **Overdue**, **Paid**, and **Cancelled** tabs. Active is the default.
- A request contains a pay name, description, due date, total amount, and a list of users who owe shares. Shares can be evenly divided or entered individually.
- All authenticated users can see all requests and participants' balances.
- Users can post payments only against their own shares. Each submission immediately counts toward settlement; there is no requester approval step.
- A card becomes Paid only when every participant's assigned share is settled. An unpaid request becomes Overdue after its due date.

**This is a payment-recording app, not a payment processor.** Recording a payment does not transfer money or independently verify that money changed hands. The interface should say “Record payment” on the final confirmation and explain that the entry counts immediately.

### Recommended initial assumptions

These choices make the specification implementable but remain configurable before implementation:

| Topic | Recommendation |
| --- | --- |
| Membership | One private group; every account belongs to that group |
| Currency | One application currency; PHP is a proposed, unconfirmed default |
| Business timezone | One IANA timezone; `Asia/Manila` is a proposed, unconfirmed default |
| Partial payments | Allowed, up to the participant's remaining balance |
| Creator | The signed-in member who enters the request. Only the creator can cancel it while open. |
| Requester | The member owed payment. Defaults to the creator; delegation allows another active member. |
| Participants and payers | Only an allocation creates a share, even for the creator or requester. Only its owner can record payments against it. |
| Dates | Allow today, future dates, and past dates; past-due requests start in Overdue |
| Edits | Only the creator may revise Active or Overdue requests (§5.9). Payment entries remain immutable. |
| Password recovery | Owner-assisted reset; no email recovery dependency |

The original “closest to today going to the furthest date in descending order” is interpreted as **nearest due date first**. This requires ascending due dates, not descending dates.

The due date is inclusive: a request due today remains Active until the next business day. This follows the requirement that dates before today are overdue. If the intended deadline is the start of the due date instead, the status predicate and tests must change together.

### Out of scope

Online money collection, receipts as proof, payment approval, public signup, recurring requests, notifications, multiple independent groups, currency conversion, refunds, deletion, and payment correction/reversal interfaces are not part of the initial release (cancellation, §5.8, is the one supported way to withdraw a mistaken request). Before production use, decide whether immutable entries without a correction workflow are sufficient. Do not silently edit the ledger to correct a mistake; a future correction feature should use audited reversals.

## 2. Recommended technical architecture

Use a TypeScript application with **Next.js** for pages and server endpoints and **PostgreSQL** for durable storage. Select supported stable versions during implementation and pin dependencies in a lockfile.

```text
Browser
  Login / Dashboard / Request Pay / Post Pay / Request Detail
       |
       | HTTPS, same-origin requests, opaque session cookie
       v
Next.js server
  Authentication + CSRF checks + request validation
       |
  Payment/request services + authorization + transaction logic
       |
  Server-only data-access layer / parameterized SQL
       |
       v
PostgreSQL
  Users | Sessions | Requests | Allocations | Payments
```

### Responsibilities

- **Browser:** render forms/cards, preview allocations, display validation messages, and refresh server data. Never determine authoritative balances, identities, or payment status.
- **Server routes:** authenticate, authorize, validate input, call services, and return safe response objects.
- **Domain services:** calculate splits, enforce ownership and balance rules, and coordinate transactions.
- **Data-access layer:** execute parameterized queries and expose only necessary data to services. Database credentials never enter a browser bundle.
- **Database:** persist records, enforce relational/row constraints, and serialize conflicting writes.

Deploy the app and database in compatible regions with connection pooling, TLS, and a private database connection where supported. No separate queue, Redis, or scheduled status job is needed for the initial design. Shared rate limiting must nevertheless work across every application instance, using a deployment-provided limiter or a database-backed implementation.

### Existing project conventions

`CLAUDE.md` contains frontend design and static-preview conventions, including a single HTML output default. Those conventions can guide a visual prototype but cannot supply secure authentication or persistent shared balances. This document proposes the server-backed production architecture; a static HTML prototype must not be presented as the complete app. No existing app code, schema, or reusable authentication functions were present when this document was created.

### Suggested implementation layout

```text
src/
  app/
    login/page.tsx
    change-password/page.tsx
    page.tsx                       # dashboard
    request-pay/page.tsx
    post-pay/page.tsx
    requests/[id]/page.tsx
    api/                           # same-origin backend endpoints
      payments/batch/route.ts      # atomic multi-share payment (POST PAY)
  components/                      # forms, cards, tabs, money/date displays
  server/
    auth/                          # password/session/provisioning helpers
    services/                      # requests and payments
    repositories/                  # database queries
    validation/                    # input schemas
    money.ts
    business-date.ts
  shared/                          # safe DTO types; never secrets/database clients
migrations/
scripts/provision-user.ts
scripts/reset-password.ts
tests/
```

This is a proposed layout, not a list of files already implemented.

## 3. Pages and user journeys

### 3.1 Login — `/login`

Inputs: login name and password. Use username and current-password autocomplete attributes and accessible labels. On success, redirect to the dashboard, or to password change when the account requires it. On failure, show “Invalid login name or password” without revealing whether the account exists.

An unauthenticated page request redirects to login; an unauthenticated API request returns `401`. Redirect targets must be validated same-origin relative paths.

### 3.2 Main page — `/`

Header:

- **Hi, <display name>**
- **REQUEST PAY** → `/request-pay`
- **POST PAY** → `/post-pay`
- Logout

The middle/lower page contains the card list and tabs:

| Tab | Included requests | Order |
| --- | --- | --- |
| Active, default | Outstanding balance and due date today or later | `due_date ASC, id ASC` |
| Overdue | Outstanding balance and due date before today | `due_date ASC, id ASC` — oldest overdue first |
| Paid | Every assigned share is settled | `created_at DESC, id ASC` — most recently posted first |
| Cancelled | A cancellation was recorded | `cancelled_at DESC, id ASC` — newest cancellation first |

Use `?tab=active`, `?tab=overdue`, `?tab=paid`, or `?tab=cancelled` for navigable state. Invalid or absent tabs default to Active. Provide loading, error/retry, and empty states for each tab. Empty Active does not mean there are no overdue obligations.

#### Filters and balances

**Filter** narrows cards and counts across tabs, not the personal summary or POST PAY. Both bounds (`from`, `to`) are optional and inclusive. Cards, counts and filtered balances compare `due_date` directly, without timezone conversion. Choose a member (`user`) to enable **Direction**. Clearing the member resets it to ALL without clearing dates. Everyone + ALL applies no member restriction. Show the current tab count and total matches; an empty tab links to nonempty tabs. Session storage remembers the filter per user in this browser tab.

| Direction | Matching requests for the selected member |
| --- | --- |
| REQUESTED (`requested`) | The member is the requester. Entering a request for someone else does not qualify. |
| TO PAY (`to-pay`) | The member has a positive remaining share on Active or Overdue, or any assigned share on Paid or Cancelled. |
| ALL (`all`, default) | Either condition, with each matching request shown once. |

A settled share drops out of TO PAY even while the request stays open for others. With filters applied, the board summarizes the selected tab across all matching pages (§6.5). Active and Overdue show **Total outstanding**, Paid shows **Total paid**, and Cancelled shows **Cancelled balance · no longer owed**.

### 3.3 PAY DETAIL card and request detail — `/requests/:id`

A card contains:

- Pay name, description preview, **Requested by** (the payment recipient), due date, and status.
- Total requested, total recorded as paid, and remaining amount.
- Settled participant count, such as “2 of 3 settled.”
- Logged-in user's assigned/paid/remaining amount, or “You are not assigned to this request.”
- View details; a payment action only when the user has an outstanding share.

For delegated requests, the detail page shows **Entered by** (the creator) alongside **Requested by**. It also shows the full description, all participant names and assigned/paid/remaining amounts, and a history with payer, amount, and recording time for each payment. For a cancelled request the history begins with "Cancelled by <creator>" and its time; payments recorded before the cancellation stay listed. The creator sees a **Cancel request** action (with a confirmation step) while the request is Active or Overdue. All logged-in users may read these details, including a user's partially settled requests. Do not expose password metadata, session records, or login names in payment views.

### 3.4 REQUEST PAY — `/request-pay`

When `ENABLE_DELEGATED_REQUESTS=true`, **Request on behalf of** defaults to the signed-in member and allows another active member. Show **Payable to** before submission. Otherwise hide the selector. Send `requesterId` only for a different recipient. The server enforces the same restriction independently of the form.

Fields:

1. Pay name, required, 1–120 characters after trimming.
2. Description, optional, up to 2,000 characters; plain text only.
3. Due date, required, valid calendar date.
4. Total amount, required and greater than zero.
5. Participant selector, at least one active account, no duplicates.
6. Split mode: Even or Custom.
7. Allocation preview listing the amount each participant owes.
8. Submit at the bottom.

In Custom mode, require a positive amount for each selected participant and show the unallocated difference. Disable submission when the preview is invalid, but revalidate everything on the server. In Even mode, show exactly who receives an extra minor unit due to rounding.

On success, open the saved request detail, show confirmation, and refresh dashboard data. The card appears in Active or Overdue according to its due date. Do not show a successful card before the transaction commits. Preserve the form on a failed submission.

### 3.5 POST PAY — `/post-pay`

List only Active/Overdue requests with a positive remaining share for the authenticated user. Place overdue requests first, ordered oldest due date first, then active requests nearest due date first. A participant who has finished paying no longer sees that card here, even if other participants still owe money; the card remains visible on the dashboard.

Label each share `Pay name – Requester name` in the selection, amount editor, confirmation and results. **Details** loads `GET /api/requests/:id` into a read-only dialog using `RequestDetailView` in preview mode. Show loading and error states, omit cancellation and personal payment controls, and preserve selected shares and amounts when the dialog closes.

The user can select **one or more** share cards at once (checkbox semantics, not a single radio choice). The page shows a live tally:

| Figure | Meaning |
| --- | --- |
| **Total you owe** | Sum of the caller's remaining amounts across *all* open shares (server-computed `totalOwedMinor`, independent of the list page size), with the open-share count |
| **Paying now** | Sum of the amounts entered for the currently selected cards |
| **Left after** | Total you owe − Paying now |

Paying now and Left after recalculate instantly in the browser as cards are toggled or amounts edited. They are a preview only; the server recomputes every balance on submit. On wide screens the summary panel is sticky beside the list; at phone width, where the panel sits below the list, a compact bar pinned to the bottom of the viewport mirrors Paying now and Left after while the list scrolls.

For the selection:

1. List each selected share with its request name, due date, and remaining amount.
2. Default each selected share's amount to its full remaining share; permit a smaller positive amount per share. Validate each row independently (format, positive, not above that share's remaining amount) and show errors on the offending row.
3. Explain that submission records payments immediately and does not send money.
4. Confirm once for the whole selection: the dialog lists each share and amount, the total, and what will be left. Submit all of them as one batch with a single idempotency key (§8.3, §9.3). The batch is all-or-nothing.
5. Display the committed payments: total recorded, and per share the refreshed balance and request status.

Disable duplicate clicks for usability, but rely on server idempotency for correctness. Changing the selection or any amount starts a new intended submission and therefore a new key; a network failure or 5xx keeps the same key so a retry cannot double-record. If a balance changed in another tab, the batch is rejected as a whole; refresh, drop shares that are now settled from the selection, name the affected share, and ask the user to review rather than silently altering submitted amounts. After any refresh, selections for shares no longer listed are removed.

When the last outstanding share is settled, the entire card appears in Paid for everyone. There is no manual “mark entire request paid” action.

## 4. Account provisioning and login security

### 4.1 Provisioning accounts

The owner runs a protected operational script with a login name, display name, and initial password. This does not require an admin web interface.

- Accept the initial password through an interactive hidden prompt or protected secret input, not a command-line argument, committed seed file, or shell history.
- Normalize login names with trim + lowercase; restrict to a documented ASCII username format, such as 3–64 letters, numbers, dots, underscores, or hyphens. Store the normalized unique value.
- Preserve display names as user-facing text and escape them when rendered.
- Hash passwords with a maintained Argon2id library and a fresh library-generated salt. Baseline parameters: at least 19 MiB memory, 2 iterations, and parallelism 1; benchmark and increase appropriately for production hardware.
- Store only the encoded hash containing algorithm, parameters, salt, and hash result.
- Set `must_change_password = true`. Deliver the initial credential privately outside the app; do not write it to logs or this document.
- Require 15–256 characters for administrator-issued temporary passwords and 8–256 for user-chosen passwords, including first-login changes. Recommend long, unique passphrases and allow spaces and password-manager-generated values. Never trim or normalize passwords.

The account directory exposes only active users' IDs and display names. Existing request history continues to include deactivated users; deactivation must not erase financial records.

### 4.2 Login sequence

1. Browser sends login name/password over HTTPS to `POST /api/auth/login`.
2. Server checks same-origin/CSRF protection and shared rate limits, then normalizes the login name.
3. Fetch the account and verify the Argon2id hash. For missing accounts, perform a dummy hash verification to reduce timing differences.
4. Return the same generic failure for unknown, disabled, and incorrect-password cases; avoid permanent account lockouts that another person can trigger.
5. On success, generate a cryptographically random token of at least 32 bytes. Store its SHA-256 hash in the sessions table; send only the raw token in a cookie.
6. Replace any existing login cookie with the new session token. Never reuse a pre-login session identifier.
7. Return only safe user data. If password change is required, allow that session to access only password-change, logout, and minimal current-user endpoints.
8. After password change, clear the flag, revoke prior sessions, and create a fresh unrestricted session atomically.

A fast hash is appropriate for a high-entropy random session token; it is not appropriate for a human password.

### 4.3 Session cookie and lifetime

Recommended production cookie:

```text
__Host-session=<opaque-token>; Path=/; HttpOnly; Secure; SameSite=Lax
```

No `Domain` attribute. Use a documented development-only cookie configuration on HTTP localhost; do not weaken production settings.

Default policy: 7-day absolute expiry and 24-hour idle expiry, enforced server-side, with a browser-session cookie (no `Max-Age`) that the browser drops on close. When the user ticks **Keep me signed in** at login, the session is marked `persistent`: 30-day absolute and 14-day idle expiry, and the cookie's `Max-Age` matches the absolute expiry so it survives browser restarts. A password change keeps the current session's choice. Store `last_seen_at`, updating at a throttled interval. Each authenticated request hashes the cookie token, looks up the session, checks absolute/idle expiry, and checks whether the account is active. Expired sessions must fail even before cleanup runs.

- Logout deletes/revokes the current database session and expires the cookie.
- Owner-assisted reset replaces the password hash, sets the first-change flag, and revokes all sessions in one transaction.
- Deactivation revokes sessions and blocks subsequent access.
- Never store authentication tokens or passwords in localStorage/sessionStorage.
- Mark authenticated HTML/API responses private and non-cacheable; do not allow a CDN or shared server cache to serve one user's response to another.

Use a maintained authentication/session library where it supports these requirements, rather than inventing cryptographic primitives. Keep authorization in the service layer even if middleware already performs session checks.

### 4.4 Authorization and CSRF

| Operation | Authorization |
| --- | --- |
| Browse requests, shares, and payment history | Any active, authenticated account with completed password change |
| View participant directory | Same, but receive only IDs/display names |
| Create request | Same; creator ID comes from the session. A different recipient must be active and delegation enabled. |
| Cancel request | Only the creator of an open request, not a delegated recipient |
| Record payment | Same; allocation must belong to the authenticated user |
| Provision/reset/deactivate account | Owner's protected operational environment only |

For all state-changing requests, including login/logout, validate the `Origin` against the configured application origin and use a session-bound CSRF token for authenticated writes (with an appropriate pre-login token for login). Reject missing/invalid protection. SameSite cookies are additional protection, not the only check. Use POST for logout; GET routes must not mutate state. Do not trust client-supplied payer/creator IDs, status, remaining amount, or totals.

## 5. Persistent data model

Use PostgreSQL, schema migrations, UUID primary keys, and foreign keys with deletion restricted for financial records. Event timestamps use `TIMESTAMPTZ NOT NULL DEFAULT now()` unless otherwise noted. UUIDs are identifiers, not authorization controls.

### 5.1 `users`

| Column | Type / constraints | Purpose |
| --- | --- | --- |
| `id` | UUID PK | Stable account identity |
| `login_name` | VARCHAR(64), UNIQUE, NOT NULL | Normalized login identifier |
| `display_name` | VARCHAR(100), NOT NULL | Greeting and participant labels |
| `password_hash` | TEXT, NOT NULL | Encoded Argon2id hash |
| `must_change_password` | BOOLEAN, NOT NULL | Restrict initial/reset sessions |
| `is_active` | BOOLEAN, NOT NULL | Access and new-allocation eligibility |
| `created_at`, `updated_at` | TIMESTAMPTZ | Account timestamps |

### 5.2 `sessions`

| Column | Type / constraints | Purpose |
| --- | --- | --- |
| `id` | UUID PK | Session record |
| `user_id` | UUID FK → users | Owner |
| `token_hash` | BYTEA, UNIQUE, NOT NULL | Hash of opaque cookie token |
| `csrf_token_hash` | BYTEA, NOT NULL | Hash used to verify session-bound CSRF token |
| `created_at` | TIMESTAMPTZ | Start time |
| `last_seen_at` | TIMESTAMPTZ | Idle-expiry tracking |
| `expires_at` | TIMESTAMPTZ, NOT NULL | Absolute expiry |
| `persistent` | BOOLEAN, NOT NULL, default false | "Keep me signed in": longer lifetime, persistent cookie |

Provide indexes on `user_id` and `expires_at`. Session cleanup may delete expired rows, but is not part of authorization correctness.

### 5.3 `pay_requests`

| Column | Type / constraints | Purpose |
| --- | --- | --- |
| `id` | UUID PK | Request identity |
| `created_by` | UUID FK → users, NOT NULL | Authenticated creator; controls cancellation and scopes retries |
| `requester_id` | UUID FK → users, nullable, ON DELETE RESTRICT | Delegated recipient; NULL means the creator |
| `pay_name` | VARCHAR(120), NOT NULL | Card title |
| `description` | TEXT, NOT NULL, default empty | Plain-text details |
| `due_date` | DATE, NOT NULL | Inclusive business-calendar deadline |
| `total_amount_minor` | BIGINT, CHECK > 0 | Requested amount in minor units |
| `currency` | CHAR(3), NOT NULL | Application currency captured at creation |
| `split_mode` | TEXT, CHECK IN ('even', 'custom') | Allocation method |
| `creation_key` | UUID, NOT NULL | Client retry identity |
| `creation_payload_hash` | BYTEA, NOT NULL | Detect key reuse with different input |
| `created_at` | TIMESTAMPTZ | Creation time |

Migration `004_requester.sql` adds `requester_id` without a backfill. Resolve the requester as `COALESCE(requester_id, created_by)` for cards, details, filters and balances. This preserves existing rows and writes from older clients. The feature flag never changes how stored requests are read.

Unique constraint: `(created_by, creation_key)`. Index `(due_date, id)` and `created_by`. No persisted status or balance columns: those are derived from allocations/payments. Creation keys make request creation retry-safe as well as payment recording.

### 5.4 `request_allocations`

| Column | Type / constraints | Purpose |
| --- | --- | --- |
| `id` | UUID PK | A participant's share |
| `request_id` | UUID FK → pay_requests, NOT NULL | Parent card |
| `user_id` | UUID FK → users, NOT NULL | Person who owes this share |
| `allocated_amount_minor` | BIGINT, CHECK > 0 | Exact assigned amount |
| `created_at` | TIMESTAMPTZ | Assignment time |

Unique `(request_id, allocation_version, user_id)` prevents duplicate participants in a share set. Add unique `(id, user_id)` to support the composite ownership foreign key below, and index `(user_id, request_id)` for POST PAY queries.

### 5.5 `payments`

| Column | Type / constraints | Purpose |
| --- | --- | --- |
| `id` | UUID PK | Immutable payment record |
| `allocation_id` | UUID, NOT NULL | Paid share |
| `payer_user_id` | UUID, NOT NULL | Actor; always the allocation owner |
| `amount_minor` | BIGINT, CHECK > 0 | Recorded payment amount |
| `idempotency_key` | UUID, NOT NULL | Client-generated submission identity |
| `payload_hash` | BYTEA, NOT NULL | Canonical allocation/amount fingerprint |
| `recorded_at` | TIMESTAMPTZ | Server-recorded event time |

Composite FK `(allocation_id, payer_user_id)` → `request_allocations(id, user_id)` enforces payer ownership at the database level. Unique `(payer_user_id, idempotency_key)` prevents duplicate payments. Index `(allocation_id, recorded_at, id)`.

`recorded_at` means when the entry was saved, not when an externally verified bank transfer occurred. No provider transaction ID or external payment status is needed.

### 5.6 Cross-row invariants

The following cannot be enforced with a simple row CHECK constraint:

- Every request has at least one allocation.
- Sum of allocations equals the request total.
- Sum of a participant's payments never exceeds their allocation.

Enforce these in transactions through the server-only service layer. Grant the runtime database role only the operations required, keep financial update/delete privileges restricted, and prohibit arbitrary direct writes. Owner scripts must use the same invariants. A periodic read-only reconciliation query can detect violations, but must not silently “repair” money records. Deferred constraint triggers can provide additional protection if future integrations introduce other database writers.

### 5.8 `request_cancellations`

| Column | Type | Notes |
| --- | --- | --- |
| `request_id` | UUID PK, FK → `pay_requests` | At most one cancellation per request |
| `cancelled_by` | UUID FK → `users` | Must be the request's creator (trigger-enforced) |
| `cancelled_at` | TIMESTAMPTZ | Server time |

Cancelling appends one immutable row; it never updates or deletes the request, its allocations, or its payments. Rules, enforced in the service and again by triggers: only the creator may cancel; a fully paid request cannot be cancelled; once cancelled, no new payment may be inserted for any of its allocations (an idempotent retry of a payment recorded before the cancellation still replays). Cancel and payment both lock the `pay_requests` row first, so they serialize. Cancelling twice is a harmless no-op. Cancelled requests appear under a **Cancelled** tab ordered by `cancelled_at DESC, id ASC`, and are excluded from POST PAY and the personal owed summary.

### 5.9 `request_revisions` (migration 005)

`PATCH /api/requests/:id` accepts `{ revision, paidMinor, changes }` with session, CSRF and write limits. The creator can submit either the creation fields or just `payName` and `description`. Lock the original request first, like payments and cancellation. Reject closed requests, stale versions or payment totals, and any non-text edit after a payment. Keep the draft visible on conflict.

Each revision appends a snapshot with editor and time. `current_requests` projects the latest revision over the original ID, creator, currency and posting time. Version zero is the original bill. Text edits reuse the allocation version. Financial edits create a fresh set of allocation IDs, with a deferred sum check per version. `allocation_balances` includes only current shares. Both payment paths recheck the share under the parent lock and reject obsolete IDs with `STALE_SHARE`.

### 5.7 Source of truth

PostgreSQL contains authoritative accounts, sessions, requests, allocations, and payments. Browser storage may remember a tab or draft for convenience but must not store authoritative balances or credentials. Financial data must survive reloads, browser changes, deployments, and application-server restarts.

## 6. Monetary calculations

### 6.1 Representation

Store integer minor units, never floating-point money. For PHP, `100.00` is `10000` centavos. Parse human decimal input as a string using the configured currency exponent; reject excess precision rather than rounding silently.

Use `BigInt` or exact decimal tooling for server arithmetic. Serialize minor-unit values as decimal strings in JSON because JavaScript JSON does not directly support BigInt and large integers can lose precision. Validate against a documented business maximum below PostgreSQL BIGINT limits. Apply the same bound to totals and sums.

The initial application accepts only its configured currency. Do not mix currencies inside a request or aggregate them as though equivalent. Changing the configured currency is a migration/product decision, not a conversion of historical amounts.

### 6.2 Even split

For total `T` minor units across `N` unique participants:

```text
base = T div N
remainder = T mod N
Each participant gets base.
The first remainder participants get one extra minor unit.
```

Sort selected users by their UUID text ascending before distributing remainder units. Use the same order in preview and server calculation. Store the resulting allocations so future name/order changes cannot alter shares.

Example: PHP 100.00 split three ways becomes PHP 33.34, PHP 33.33, and PHP 33.33, totaling PHP 100.00 exactly.

Reject `T < N` for an even split, since this design requires each participant to owe at least one minor unit. Explain the error and suggest fewer participants or a larger total.

### 6.3 Custom split

Require one positive allocation for each selected participant, no duplicate users, and an exact sum equal to the total. Example: PHP 1,000.00 may be allocated as PHP 500.00 + PHP 300.00 + PHP 200.00. PHP 999.99 or PHP 1,000.01 is invalid for that total.

### 6.4 Balances and completion

```text
participant_paid = SUM(payments.amount_minor for the allocation), default 0
participant_remaining = allocated_amount_minor - participant_paid
request_paid = SUM(participant_paid)
request_remaining = total_amount_minor - request_paid
all_settled = every participant_remaining is exactly 0
```

A payment must satisfy `0 < amount_minor <= participant_remaining`. Under the allocation-sum invariant, all participants being settled is equivalent to the request reaching its total. Use the per-participant rule for correctness; never let one participant overpay to hide another participant's unpaid share.

On a fully paid request, `settled_at` is the latest `recorded_at` among its payments. Otherwise it is null. Immutable positive payments make this derived completion time stable.

### 6.5 Filtered dashboard balances

Sum individual allocations, not bill totals. Use the same dates, tab and read snapshot as the cards, without the page cursor or limit. On Paid use `paid_minor`; otherwise use `remaining_minor`. Exclude zero amounts. A cancelled remainder is historical, not an outstanding debt.

| `kind` | Included allocations | Group by |
| --- | --- | --- |
| `incoming` | Others' shares payable to the selected requester (ALL or REQUESTED) | Participant |
| `outgoing` | Selected member's shares payable to others (ALL or TO PAY) | Requester |
| `self` | Selected member is both requester and participant (any direction) | Selected member |
| `everyone` | Date filter without a selected member | Requester |

Count each self-share once. The total adds all included amounts without netting: PHP 500 owed to the member and PHP 300 they owe show PHP 800 under ALL, not PHP 200.

## 7. Date storage, timezone, and tab classification

### 7.1 Calendar dates versus event timestamps

- `due_date` is a SQL **DATE** and travels through APIs as `YYYY-MM-DD`. It has no time or UTC offset.
- `created_at`, `recorded_at`, and session times are **TIMESTAMPTZ** values representing absolute instants; APIs return ISO 8601 timestamps in UTC, such as `2026-11-07T15:30:00Z`.
- Display event timestamps in `APP_TIMEZONE` and show that timezone near date-sensitive UI.
- Do not parse a date-only due date as a UTC JavaScript timestamp and then shift it into a browser timezone. Preserve its calendar components for formatting.
- Derive `business_today` from the server/database clock in the configured IANA timezone, never from the user's device clock.

Example PostgreSQL expression, with the timezone passed as a validated configuration value:

```sql
SELECT (CURRENT_TIMESTAMP AT TIME ZONE $1)::date AS business_today;
```

Use one business-date value for the entire list query, including counts and filters. Return it and the application timezone in dashboard metadata. Do not use a database session's implicit `CURRENT_DATE` unless that session is deliberately configured to the same timezone.

### 7.2 Authoritative status rule

```text
if the request has a cancellation:
    CANCELLED
else if every allocation has remaining = 0:
    PAID
else if due_date < business_today:
    OVERDUE
else:
    ACTIVE
```

Paid takes precedence over the deadline. Requests do not physically move between database tables; only the tab filter changes. A database view or shared query builder should define this logic once for dashboard counts, detail responses, and POST PAY eligibility.

Example for a request due `2026-11-07` in `Asia/Manila`:

| Local date/time | Remaining balance | Status |
| --- | --- | --- |
| November 7, 23:59:59 | PHP 100.00 | Active |
| November 8, 00:00:00 | PHP 100.00 | Overdue |
| November 8, 10:00:00, after final payment | PHP 0.00 | Paid |

There is no required midnight cron job. Every fresh read classifies correctly even if the app was asleep at midnight.

### 7.3 Keeping an open page current

Refetch after request/payment mutations, on window focus, and at the next midnight in the application timezone. A modest periodic refresh can keep other users' changes visible. Recompute midnight using timezone-aware calendar operations rather than adding a fixed 24 hours; daylight-saving transitions may make days shorter or longer.

Treat browser timers as a refresh convenience only. The server recomputes eligibility and balances for every mutation. Return refreshed status and totals after commits. A change to the application timezone affects deadline interpretation for all outstanding requests and therefore requires deliberate operational approval.

## 8. API contracts

All endpoints are same-origin JSON over HTTPS. Except login, only authenticated users may call these endpoints; sessions requiring a password change have restricted access as described above. Financial mutations require CSRF protection.

| Method and path | Purpose |
| --- | --- |
| `POST /api/auth/login` | Verify credentials and issue session cookie |
| `POST /api/auth/logout` | Revoke current session and clear cookie |
| `POST /api/auth/change-password` | Verify current password, set new hash, rotate/revoke sessions |
| `GET /api/me` | Safe current-user profile and password-change requirement |
| `GET /api/users` | Paginated/searchable active-user IDs and display names |
| `GET /api/requests?tab=active&cursor=...` | Dashboard cards, counts, filtered balances and date/timezone metadata |
| `GET /api/requests/:id` | Request details, participant balances, paginated history |
| `POST /api/requests` | Atomically create request and allocations |
| `GET /api/payable-requests?cursor=...` | Active/overdue requests with caller's outstanding share |
| `POST /api/allocations/:id/payments` | Record a payment against caller's own allocation |
| `POST /api/payments/batch` | Atomically record payments against several of the caller's own allocations |

### 8.1 Create request example

Header: `Idempotency-Key: <new UUID for this intended submission>`

```json
{
  "payName": "Shared dinner",
  "description": "Dinner split among three participants",
  "dueDate": "2026-11-15",
  "totalAmountMinor": "10000",
  "splitMode": "even",
  "participantIds": ["<user-a-uuid>", "<user-b-uuid>", "<user-c-uuid>"]
}
```

For either split mode, optional `requesterId` is the UUID of the payment recipient. Omission or the creator's own UUID means a self-request. A different UUID does not change who created the request or who can pay or cancel it.

For Custom mode, provide `allocations: [{ "userId": "<uuid>", "amountMinor": "5000" }, ...]` instead of `participantIds`. Reject mixed or ambiguous payload shapes. The server gets creator identity from the session and currency from application configuration, computes/validates allocations, and returns `{ request, replayed }` with the committed detail DTO in `request` (`201` for creation, `200` for replay). Never accept a client-calculated status or paid amount.

### 8.2 Record payment example

Header: `Idempotency-Key: <new UUID for this intended submission>`

```json
{
  "amountMinor": "2500"
}
```

The URL identifies the allocation; the session identifies the payer. A success response contains payment ID, recorded amount/time, allocation remaining amount, and current request totals/status. A retry with the same key/payload returns the same payment ID without inserting a second record; refreshed balances in the replay response may reflect newer payments.

### 8.3 Record payment batch example

Header: `Idempotency-Key: <new UUID for this intended batch>`

```json
{
  "items": [
    { "allocationId": "<allocation-a-uuid>", "amountMinor": "2500" },
    { "allocationId": "<allocation-b-uuid>", "amountMinor": "10000" }
  ]
}
```

One key covers the whole batch. `items` holds 1–50 entries; each `allocationId` may appear once (duplicates → `422`). Every allocation must belong to the session user. POST PAY uses this endpoint for one share or many; the single-allocation endpoint remains for compatibility.

Success returns `201` (or `200` for a replay):

```json
{
  "replayed": false,
  "totalMinor": "12500",
  "recordedAt": "2026-11-14T08:30:00.000Z",
  "items": [ /* one record-payment result (§8.2) per item */ ]
}
```

Failures reject the entire batch. `409 AMOUNT_EXCEEDS_REMAINING` / `ALREADY_SETTLED` include `fields.allocationId` and `fields.remainingMinor` so the client can identify the share to review.

### 8.4 Read response fields

A card DTO includes request ID/name/description preview, `creatorName`, `requesterName`, `delegated` (true when the recipient differs from the creator), due date, currency, total/paid/remaining minor-unit strings, derived status, settled participant count, participant count, optional `settledAt`, and caller's allocation summary or null. List metadata includes business date, timezone, tab counts, and next cursor. The payable list (`GET /api/payable-requests`) also includes `totalOwedMinor` (sum of the caller's remaining amounts over all payable shares) and `openShareCount`; both are computed in the same snapshot but independently of the cursor and page size.

`GET /api/requests` accepts `from`, `to`, `user` (UUID) and `direction` (`all`, `requested`, `to-pay`; §3.2). For example, `?tab=active&user=<uuid>&direction=to-pay` lists that member's outstanding Active shares. Bind cursors to tab, dates, member and direction.

The list includes `filtered` (boolean) and `balances` (empty when unfiltered). Each balance line has `kind` (§6.5), `id` (grouped member UUID), `name` (display name) and `amount` (minor-unit string, e.g. `"50000"` for PHP 500.00).

Use bounded page sizes (default 20, maximum 100). Use keyset cursors containing the relevant sort key and ID; validate them and bind them to the selected filter. Tabs can change between requests as payments occur, so provide refresh behavior rather than promising a frozen snapshot across pages. For a single response, compute cards and counts from one SQL statement or consistent read snapshot. Aggregate payment totals per allocation before joining to request totals to avoid double counting amounts across one-to-many joins.

### 8.5 Errors

Use a consistent envelope:

```json
{
  "error": {
    "code": "AMOUNT_EXCEEDS_REMAINING",
    "message": "The payment exceeds your current remaining balance.",
    "fields": { "amountMinor": "Review the refreshed balance." }
  }
}
```

- `400`: malformed JSON, invalid cursor, or required idempotency key missing.
- `401`: missing/expired session or invalid login.
- `403`: disabled/restricted account, invalid CSRF, or attempted payment for another user.
- `404`: nonexistent request/allocation.
- `409`: balance changed, already settled, or idempotency key reused with different input.
- `422`: invalid date/amount, allocation mismatch, duplicate/inactive participant, or field limits.
- `429`: rate limit; include retry guidance.
- `500`: generic internal error; log a correlation ID without sensitive input.

Request-specific errors:

- `400 INVALID_FILTER`: unknown direction, or `requested`/`to-pay` without `user`.
- `403 DELEGATION_DISABLED`: new delegated request while delegation is disabled.
- `422 INVALID_REQUESTER`: delegated recipient UUID does not identify an active member.

## 9. Transactions, concurrency, and retry safety

### 9.1 Creating a request

1. Authenticate, enforce CSRF, and parse/validate the payload and idempotency key.
2. Lowercase `requesterId` and omit it for self-requests to preserve legacy fingerprints. Include a different recipient in the canonical payload fingerprint; changing recipients with the same key returns `409`. Participant order is normalized for Even mode; custom allocations are sorted by user ID.
3. Begin a database transaction. Check for an existing request with `(creator, creation_key)`; return it for matching input or reject mismatched input.
4. Only after checking for replay, enforce the delegation flag for new delegated requests. Validate and lock participants and any delegated requester in deterministic ID order while checking active eligibility, so concurrent deactivation cannot invalidate this check mid-write.
5. Calculate allocations with exact arithmetic and verify their sum.
6. Insert the request and all allocations, then commit. No request without allocations is externally visible.
7. If a concurrent duplicate hits the unique creation-key constraint, roll back and fetch the committed winner in a new transaction; compare fingerprints and return/reject accordingly.

For a network timeout, retain and reuse the same key for the same intended submission. Generate a new key only for a genuinely new request. Financial creation keys are retained with their records.

### 9.2 Recording a payment

Use PostgreSQL READ COMMITTED transactions with explicit row locks. Every payment writer must follow the same locking protocol.

1. Authenticate and enforce CSRF; validate a positive bounded minor-unit amount and key.
2. Begin the transaction. Resolve the immutable allocation-to-request link.
3. Lock the parent request row with `SELECT ... FOR UPDATE`, then lock the allocation row. This serializes payment changes on a card and gives a stable request-wide total during the write.
4. Recheck allocation ownership against the authenticated user. The request must exist; overdue requests are still payable.
5. Look up `(payer_user_id, idempotency_key)` **before rejecting an already-settled balance**. For a matching allocation/amount fingerprint, return the existing payment; for a mismatch, reject with `409`.
6. Aggregate committed payments for the locked allocation and compute its remaining amount.
7. Reject if already settled or if the amount exceeds the remaining amount. Never clamp an excessive payment automatically.
8. Insert the immutable payment with the server timestamp and payload hash.
9. Recompute allocation/request totals and status using the same transaction, then commit.
10. Return success only after commit and invalidate/refetch affected page data.

A unique-key race can still occur when the same user reuses one key on different requests. On a uniqueness violation, roll back the transaction, read the winning payment, and either replay it if the fingerprint matches or return `409`. Do not continue querying an aborted PostgreSQL transaction.

Multi-request writes follow §9.3. Retry only recognized transient database failures with a small bounded retry policy and the same idempotency key.

### 9.3 Recording a payment batch

A batch is one transaction applying the §9.2 rules to every item; it commits all payments or none.

1. Authenticate, enforce CSRF, validate 1–50 items with unique allocation IDs and positive bounded amounts, and require the batch idempotency key.
2. Canonicalize the batch (items sorted by allocation ID) and compute one fingerprint over it. Each item gets a deterministic per-item key derived from `(batch key, allocation ID)`, stored in `payments.idempotency_key`; every row stores the batch fingerprint as `payload_hash`. The existing unique `(payer_user_id, idempotency_key)` constraint therefore protects batches with no schema change.
3. Begin the transaction and resolve all allocation-to-request links (`404` if any is missing).
4. Lock parent request rows `FOR UPDATE` **in ascending request-ID order**, then allocation rows **in ascending allocation-ID order**. Every multi-request writer uses this order, so overlapping batches cannot deadlock.
5. Recheck ownership of every allocation (`403` if any fails).
6. Look up the derived keys **before checking balances**. If all exist with a matching fingerprint, replay the original payments with fresh balances. If any exists with a different fingerprint, or only some exist, reject with `409 IDEMPOTENCY_KEY_REUSED`.
7. Compute each allocation's remaining amount. If any is settled or exceeded, reject the whole batch with `409`, naming the allocation. Never clamp.
8. Insert every payment, recompute each allocation/request snapshot in the same transaction, then commit.

On a unique-key violation, roll back and resolve the winner in a new transaction exactly as in §9.2.

### 9.4 Examples of protected races

- Two tabs each submit PHP 100.00 against the same PHP 100.00 balance with different keys: one succeeds; the other sees zero remaining after acquiring the lock and fails.
- One submission is retried because the response was lost: the same key returns the original payment, not another debit from the share.
- Two different participants finish the same card concurrently: serialized request locks ensure the last committed payment produces Paid with correct totals.
- A request crosses midnight during payment entry: the server recomputes status; an outstanding card may now be Overdue, but the payment remains permitted.
- Two tabs submit overlapping batches (shares A+B and B+C) that each pay B in full: ordered locking serializes them without deadlock; the second sees B settled and fails as a whole, recording neither A nor C from that batch.

## 10. Security, privacy, and operations

### Security controls

- HTTPS everywhere in production; secure headers and a restrictive Content Security Policy.
- Server-side validation at every boundary, bounded body sizes, parameterized SQL, and plain-text escaped descriptions/names.
- Authentication on every private route and authorization in every mutation service; hiding a button is not access control.
- No credentials, raw session/CSRF tokens, request bodies containing passwords, or connection strings in logs/analytics.
- Environment/secret-manager storage for database credentials; only explicitly public configuration enters frontend bundles.
- A limited runtime database role and separate migration/provisioning privileges.
- Rate limits for login and write endpoints; reject abuse without making username existence observable.
- Dependency updates, secret scanning, and production error responses that do not expose stack traces.

### Privacy boundary

All-account visibility is intentional, not accidental: every member can see every card, participant balance, and recorded payment history. The owner should explain this before provisioning accounts. This design is unsuitable for separate private groups without adding group membership and tenant-level authorization to every query.

### Rolling out delegated requests

Back up the database and apply migration 004 before deploying the updated queries, even with `ENABLE_DELEGATED_REQUESTS=false` (the default). Verify requester attribution on every instance before enabling new delegated writes. To stop those writes, disable the flag and restart or redeploy. Keep the column and updated readers: older code would attribute delegated requests to their creators. Matching retries still replay (§9.1).

### Persistence and backups

Use managed PostgreSQL or persistent database volumes, never an ephemeral application filesystem. Enable encrypted backups and point-in-time recovery where available. Proposed initial targets, subject to owner approval: recovery point within 24 hours and restoration within one business day; choose backup frequency and hosting accordingly. Test restoration into an isolated environment before relying on backups.

Run versioned migrations through deployment tooling. Use transactional migrations when supported, and a separate controlled procedure for operations such as concurrent index creation. Back up before destructive migrations; avoid destructive schema changes in the initial release.

Session cleanup can run periodically without affecting correctness. Status recalculation does not require a scheduled task. Log operational events using correlation IDs, account IDs, request IDs, and payment IDs without unnecessary personal data. Monitor failed writes, login abuse, database errors, and reconciliation failures.

The initial database ledger is immutable to normal application operations, not cryptographically tamper-proof against privileged administrators. Do not claim otherwise.

## 11. Worked lifecycle

Assume PHP, Asia/Manila, and a request due November 15, 2026:

1. A member creates “Shared dinner” for PHP 1,000.00 with custom shares: User A PHP 500.00, User B PHP 300.00, User C PHP 200.00.
2. Before November 16, the card is Active. Every logged-in user can view it.
3. User A records PHP 200.00. Their remaining share is PHP 300.00; the request remaining amount is PHP 800.00. The card is still Active.
4. User B records PHP 300.00. Their share is settled, so this card disappears from their POST PAY page, but remains on the shared dashboard.
5. At November 16, 00:00 in the application timezone, PHP 500.00 remains. Fresh reads classify the card as Overdue.
6. User A records their remaining PHP 300.00. The request remains Overdue because User C still owes PHP 200.00.
7. User C records PHP 200.00. All shares are now settled, the card becomes Paid, and the latest payment recording time becomes `settled_at`.
8. Replaying User C's submission with the same key does not create another payment.

### Delegated example

Alex enters a PHP 1,000 request for Bea, split equally between Carlo and Dana. The card says **Requested by Bea**; details add **Entered by Alex**. Only Alex can cancel while open. When Carlo records PHP 500, the request leaves Carlo's open TO PAY results. Bea's REQUESTED summary still shows PHP 500 owed by Dana. Neither Alex nor Bea owes a share.

## 12. Verification and acceptance criteria

These are tests to implement with the future application, not tests already executed.

### Authentication and access

- Provisioning stores a verifiable Argon2id hash and never a plaintext password.
- Login works with normalized usernames, but passwords are compared without trimming/normalization.
- Invalid, unknown, and disabled accounts get generic failures; rate limits span application instances.
- First-login/reset sessions cannot browse financial data before changing the password.
- Logout, idle expiry, absolute expiry, reset, and deactivation invalidate access.
- Missing/invalid CSRF protection rejects writes, including login/logout.
- One user can view another participant's balance but cannot post against that participant's allocation, including by direct API calls.
- Browser/shared caches cannot expose authenticated pages after logout or across accounts.

### Amounts and requests

- Even split PHP 100.00 three ways yields 33.34 + 33.33 + 33.33 deterministically.
- Reject zero/negative amounts, extra decimal places, out-of-range amounts, duplicate users, empty participant lists, and even splits that produce zero shares.
- Custom allocations must exactly match the total.
- Invalid or inactive users cause the entire create transaction to roll back.
- Retrying request creation with the same key creates exactly one card; mismatched reuse fails.
- A partial payment reduces only the caller's own share; overpayment fails.
- The request is Paid only when every participant is settled.

### Delegation and filtered balances

- With delegation disabled, accept self-requests, reject new delegated requests, and preserve attribution and matching retries for existing ones.
- Reject inactive or unknown recipients. Verify creator-only cancellation, own-share payment permissions and a conflict on changing recipients with the same key.
- Check all three directions against the delegated example. Reject directional queries without a member and cursors reused across directions.
- Verify settled shares leave open TO PAY results while Paid and Cancelled retain historical shares. Check paid amounts versus cancelled remainders.
- Verify totals span pages, count self-shares once, separate incoming and outgoing amounts, and group date-only results by requester.

### Dates and queries

- Yesterday with unpaid shares is Overdue; today and tomorrow are Active.
- Fully paid requests remain Paid regardless of due date.
- Test one second before and at local midnight with a browser in another timezone.
- Test valid leap days, invalid calendar dates, and timezone configurations with daylight-saving transitions.
- A date-only due date never shifts by a day during rendering.
- Active sorts nearest first; Overdue oldest first; Paid newest posted first; Cancelled newest cancellation first, all with deterministic tie-breaks.
- List counts and card filters use the same status calculation; aggregate joins never duplicate money totals.
- POST PAY excludes unassigned requests and already-settled personal shares.
- POST PAY `totalOwedMinor` equals the sum of the caller's remaining shares, including when more shares exist than one page returns.

### Concurrency and recovery

- Concurrent final payments do not overpay an allocation or incorrectly mark the request Paid.
- Identical retries return one payment record, including a retry after full settlement.
- Reusing a key with a different amount or allocation fails, including concurrent requests across different cards.
- A payment batch is all-or-nothing: one over-limit, settled, or foreign item records nothing.
- Retrying a batch with the same key returns the same payment IDs; the same key with a different batch fails with `409`.
- Concurrent overlapping batches complete without deadlock and never overpay a share.
- A simulated failure before commit leaves no partial request/payment; a lost response after commit is safely retried.
- Browser reload and server restart preserve records.
- Restore a backup and verify requests, allocations, payments, and sums.

### User experience

- Login leads to the correct greeting and both requested actions.
- Active is selected by default, and empty tabs have explicit messages.
- REQUEST PAY and POST PAY work on phone-width screens with keyboard navigation, visible focus, labeled fields, and readable validation errors.
- Status is communicated with text, not color alone.
- POST PAY: distinguish same-named bills by requester. Opening and closing Details preserves selections and amounts and offers no cancellation or payment actions.

- POST PAY: selecting/deselecting cards and editing amounts updates Paying now and Left after immediately, and Left after always equals Total you owe − Paying now.
- After the final payment, refetch removes the card from Active/Overdue and shows it in Paid.
- Network errors preserve form input and do not falsely report success.

## 13. Suggested implementation phases

1. **Foundation:** confirm currency/timezone and hosting; create the server application, PostgreSQL connection, schema migrations, and exact money/date utilities.
2. **Authentication:** implement owner provisioning, login, restricted first-login password change, sessions, logout, resets, and security tests.
3. **Request creation:** implement the participant directory, split validation, atomic/idempotent creation, and details page.
4. **Dashboard:** implement derived balances/statuses, sorting, pagination, tab counts, greeting, and actions.
5. **Payment recording:** implement own-share multi-selection with live totals, partial settlement, atomic batches, locking, idempotency, and concurrency tests.
6. **Release checks:** validate responsive/accessibility behavior, midnight refresh, rate limits, security headers, database backup/restore, and full lifecycle acceptance tests.

Only this architecture document is delivered at this stage. No application, account credentials, database, payment integration, or deployed service has been created.
