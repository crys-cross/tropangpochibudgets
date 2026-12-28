# Handoff: frontend design overhaul

Written 2026-12-26. Delete this file once the overhaul has absorbed it.

## Where things stand
- The design workflow is set up: `CLAUDE.md` (how to work), `DESIGN.md` (the current look), `screenshot.mjs` (390, 768 and 1440px together) and `brand_assets/` (original Pochi art).
- No app code or styling has changed yet. The overhaul has not started, and no new direction has been chosen.
- Nothing from this session is committed. The three PNG moves from `public/pochi/` to `brand_assets/` are staged; the other changes are not.

## What the owner decided
- Most members use phones. Give mobile extra attention, without sacrificing much on desktop for people on laptops.
- The brief in `DESIGN.md` is confirmed.
- `CLAUDE.md` stays out of git.
- The frontend design will be overhauled next session. A temporary local login was skipped until then.

## Start here next session
1. Read `CLAUDE.md`, `DESIGN.md` and the "Start a design" prompt in `IMPROVEDESIGN.md`. Invoke the `frontend-design` skill before writing UI.
2. Ask the owner what the overhaul should keep. `DESIGN.md` lists Pochi, the dusk meadow, chunky pixel blocks and plain money as fixed, but that describes the old design. Also ask for any reference images.
3. Create a temporary local test login; the owner suggested this. The `tester` login in `testdemo.md` is rejected, and the other logins there were not tried. Use the local database only, never `--remote`:
   `npm run user:provision -- --login <name> --name "<Name>"`
   It asks for a password, and the first login forces a password change.
4. Capture every logged-in screen at all three widths, with animation on and off. This session only captured the login page.
5. Show three concepts, phone layout first, one bolder than asked. Wait for the owner to pick before building.

## Fixes to carry into the new design
Seen on the login page or in earlier screenshots:

| Problem | Suggested fix |
|---|---|
| On a 390×844 phone, the **Log in** button is below the first screen (about 890px down), because Pochi and his island take up the top 370px | Make the phone scene smaller or place it beside the title, so the whole form fits |
| The login **Animations** switch is about 1,050px down on a phone | Move it to the top corner. People who get motion sick need it quickly |
| In the phone top bar, the switch is only a sparkle icon | Add a short label or a clearer icon |
| Stars and clouds behind text look like stray marks | Keep them out of text areas, or put text on a solid surface |
| The line under the login form almost touches the panel | Add space below the panel's depth edge |
| Nine hex colors are written directly in `ui.css`, `pages.css`, `forms.css` and `transition.css` | Turn them into tokens in `tokens.css` |

## Mobile ideas to consider
Suggestions, not decisions:
- Put what you owe and **Post pay** first on the dashboard, since that is the main job.
- Keep the main action within thumb reach on long forms.
- Shorten the bill cards, so more than one fits on a phone screen.
- On desktop, use the extra width for a second column rather than stretching the phone layout.

## Keep working through the overhaul
- `PixelLink` page changes, the remembered Animations switch and its calm mode
- Keyboard access, visible focus, and status shown with an icon and word as well as color
- Exact amounts through `Money` or `useMoney`
- API routes, database and money rules: this is a frontend overhaul
