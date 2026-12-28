# Handoff: after 0.2.0, 3D redesign

Updated 2026-12-28.

## Outcome
- **Works as intended:** the 3D look is on every screen, with the same layouts. Type check, production build and all 69 tests pass. Every screen was compared before and after at 390, 768 and 1440px, and the production build was tried with a real login.
- **Needs improvement:** see "Known issues" in `DESIGN.md`.
- **Bugs:** none known.
- The owner closed 0.2.0 on 2026-12-28 and skipped the optional second-model review.

## Current state
- Nothing is committed; the owner does all commits. The work is on `main`, which matched `features/design-overhaul` when it started.
- Not deployed yet. There are no new migrations in 0.2.0.
- The local `pochi` database is still missing migrations 004 and 005, so its dashboard returns an error. Ask the owner before running `npm run db:migrate` on it.
- `temporary screenshots/design-concepts/` was only needed until 0.2.0 was finished. Its scene images and `scene.py` are now in `brand_assets/`. The owner decides whether to delete it.

## Next steps
1. The owner reviews, commits and deploys.
2. Confirm the login limit on the live site (`ARCHITECTURE.md` §10).

## Taking screenshots with demo data
1. Start Postgres with `npm run db:start` and create an empty database, such as `pochi_look`.
2. Load `.env.local` in a shell, then point `DATABASE_URL` at that database. Shell values win.
3. In that shell run `npm run db:migrate`, `npm run demo:seed -- --skip-password-change`, then `npm run dev`. `mika` has the best data.
4. Stop the servers and drop the database afterwards.

## Later ideas
Not part of 0.2.0, and not agreed:
- Move the phone **Log in** button and **Animations** switch into the first screen.
- Put what you owe and **Post Pay** first on the phone dashboard.
- Shorten the bill cards so more than one fits on a phone screen.
- Pochi's dashboard portrait could look worried when something is overdue and happy when all is settled. The faces already exist.
