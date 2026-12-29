# Changelog

Newest first. Each entry is headed `## X.Y.Z (YYYY-MM-DD): Title`

## 0.3.0 (2026-12-29): Groups, paying for others, and Pochi's tour

**Needs migration `006_groups.sql` before the new app goes live.** The old app can't post or pay on the updated database.

- **Groups:** every request belongs to a group, and only its members can see it. Anyone can make a group. Its creator invites people by exact login name, and they join right away. The gold plate on the dashboard names the current group and opens the Groups page, which shows what you owe in each.
- Members can leave once their shares are paid and the requests they posted are paid or cancelled. Creators can disable a group once every request is paid or cancelled. Past groups stay viewable.
- Everything from before this version is in **Tropang Pochi**, created by `kuyang`. New accounts start with no group.
- **Pay for others:** record a payment on another member's share from Post Pay, a request's details, or a card. The history shows both names, such as "Mika for Bea recorded ₱312.50".
- **Pochi's tour:** tap Pochi's picture for a silent one-minute video, with phone and desktop versions and the steps as text.
- **Show password** on the login screen.
- Post Pay records nothing if a balance changed after you reviewed it.
- Fixed: if the connection dropped while a payment was saving, trying again could record part of it twice.

## 0.2.0 (2026-12-28): 3D Pochi, same layouts

A new look on every page. Wording, money, dates, login, API and database are unchanged, and nothing needs migrating.

- **Pochi** is a rendered 3D capybara with a green hat, paw coin and bag. The meadow, island, moon and main icons match him.
- **Easier to read:** rounded letters replace the pixel font, and colors are brighter. The amount in the payment confirmation uses the same font as every other amount.
- **Smoother motion:** the same five page changes with the same timing. The **Animations** switch still turns them off.
- Amounts no longer break in the middle of a number, and very large bills no longer make panels overlap on the details page.
- Fields that are locked after a payment now look locked.
- Fixed the "Clear filter" link that was too pale to read on an empty dashboard.
- Keyboard focus is easier to see on light panels.

## 0.1.0 (2026-12-27): Shared bills with Pochi

The first numbered version. It covers everything built so far.

- **Request Pay:** split a bill evenly or with custom amounts. The person who entered a request can cancel it while it's open, or edit it. After a partial payment, only the name and description can change.
- Requests can be entered on behalf of another member. This is off unless `ENABLE_DELEGATED_REQUESTS` is `true`.
- **Post Pay:** record full or partial payments for one or more of your own shares at once.
- **Dashboard:** requests sorted into Active, Overdue, Paid and Cancelled, with filters for member, direction and due date, and totals for whatever is filtered.
- Private accounts created by the owner, with a forced password change at first login and a "Keep me signed in" option.
- Pochi the capybara guides every screen and has his own routine for each page change. An **Animations** switch turns the motion off.
