# Handoff: after 0.3.0, Groups, paying for others, and Pochi's tour

Updated 2026-12-29.

## Outcome
- **Works as intended:** groups, paying for others, the tour video and Show password. Type check, build and all 86 tests pass, and the flows were tried in a real browser at 390, 768 and 1440px.
- **Reviewed** by the astra agent: seven findings, five fixed. Two rejected: the short upgrade gap below, and a batch key reused for entirely different shares (`ARCHITECTURE.md` §9.3).
- **Needs improvement:** see "Known issues" in `DESIGN.md`.
- **Bugs:** none known.

## Current state
- **The live Supabase database already has migration 006** (applied 2026-12-29). Tropang Pochi has all 5 accounts and 25 requests, created by `kuyang`.
- **Until 0.3.0 is deployed, the live site can show bills but can't post or pay.** Don't deploy or roll back to an older version.
- Nothing is committed. The work is on `features/groups`. The owner does all commits.
- Backup from just before the migration: `.data/backups/supabase-before-006.json`. It holds real data and password hashes, is not in git, and was restored successfully in a local rehearsal.
- The local `pochi` database is still missing migrations 004 to 006, so its dashboard returns an error. Ask the owner before migrating it; it needs `--local-creator-login=<name>`.

## Next steps
1. The owner commits, pushes, and merges into `main` so Netlify deploys.
2. Check the live site: log in, see **GROUPS: Tropang Pochi**, compare a few bills, and try the tour on a real phone.
3. Confirm the login limit on the live site (`ARCHITECTURE.md` §10).
4. Set up regular backups.

## Taking screenshots with demo data
1. Start Postgres with `npm run db:start` and create an empty database, such as `pochi_look`.
2. Load `.env.local` in a shell, then point `DATABASE_URL` at that database. Shell values win.
3. In that shell run `npm run db:migrate`, `npm run demo:seed -- --skip-password-change`, then `npm run dev`. `mika` has the best data.
4. Stop the servers and drop the database afterwards.

## Later ideas
Not agreed yet:
- Move the phone **Log in** button and **Animations** switch into the first screen.
- Put what you owe and **Post Pay** first on the phone dashboard.
- Shorten the bill cards so more than one fits on a phone screen.
- Pochi's dashboard portrait could look worried when something is overdue and happy when all is settled. The faces already exist.
