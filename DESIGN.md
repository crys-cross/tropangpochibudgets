# Design: Tropang Pochi

Status: in use. Written on 2026-12-26 from the design that already exists. The owner confirmed the brief that day and plans to overhaul the design next; see `HANDOFF.md`.

## Brief
- **Client:** a private group of friends (a barkada). The group owner sets up the accounts.
- **Audience:** members of that group, mostly on their phones, sometimes on laptops
- **Main job:** see what you owe, then record what you paid
- **Should feel:** warm, playful, clear about money
- **Should not feel:** like a bank, a spreadsheet or a debt collector

## The idea
Settling up with friends is a cozy pixel game. Pochi the capybara guides you through a pine meadow at dusk, where bills are chunky blocks, progress is a bar of gold, and even the moon is a coin with a paw print.

**The one memorable thing:** Pochi. He reacts to what you do and carries you from page to page.

## Room to be creative
**Keep these:**
1. Pochi, with his coin, sprout and green wallet.
2. The dusk pine meadow behind every screen.
3. Chunky pixel blocks: 4px outlines, square corners and visible depth.
4. Plain, exact money. Amounts are always written out and easy to read.

**Everything else is a starting point.** If a rule below stands in the way of a better idea, suggest the idea and change the rule.

## Color
Main tokens; the full set is in `src/styles/tokens.css`. The palette comes from Pochi himself.

| Token | Value | Use |
|---|---|---|
| `--pine-950` / `--pine-900` | `#0d201b` / `#12302a` | Night background, dark panels |
| `--mint-100` / `--mint-50` | `#e4efda` / `#f3f8ee` | Paper panels / inputs and light text |
| `--cocoa` / `--cocoa-2` | `#4a3328` / `#6b4d3d` | Outlines and text on paper / secondary text |
| `--gold` | `#f0bc50` | Main action, coins, progress, Paid, focus ring |
| `--teal` | `#39715e` | Second action, Active |
| `--berry` | `#b43f5a` | Overdue and errors |

Status always has an icon and a word as well as a color, so it works for people who can't tell the colors apart.

## Type
| Role | Font | How it's used |
|---|---|---|
| Display | Pixelify Sans | Headings, labels, buttons, tabs, tags |
| Text | M PLUS Rounded 1c | Body text and all amounts |

- Amounts use the text font at weight 800 with `tabular-nums`, because pixel digits are harder to read.
- Common ligatures are off, because the pixel font draws "fi" badly ("filter" looks like "Alter").

## Layout
- One column up to 1080px wide, centered over the fixed meadow. Forms gain a summary column at 960px.
- Spacing uses `--s1` to `--s9`, all multiples of 4px, to stay on the pixel grid.
- Three levels of depth: meadow, raised panels, floating dialogs.
- The bottom of each page stays clear so the hills show.

## Signature elements
| Element | What it's for |
|---|---|
| Pochi (`Pochi.tsx`) | Guide and feedback: blinks, hops, cheers, shakes, worries. Shown at whole-number pixel sizes so he stays crisp |
| Speech box | Pochi tells you what you owe, typed out on the dashboard |
| Block button | Rises on hover and presses down into its base |
| Coin meter | Ten segments showing how much of a bill is recorded. Decorative, since the amounts are written beside it |
| Pixel icons (`icons.tsx`) | Drawn on a pixel grid to match Pochi |
| Paw coin | Logo, moon, and the reward when a payment is recorded |

## Motion
- **Alive on its own:** Pochi blinks, the login island floats, clouds drift, a few stars twinkle.
- **Answers the visitor:** buttons spring, cards are dealt in when a tab changes, and Pochi hops when custom shares add up and shakes on errors.
- **The big moment:** Pochi's page changes. He drops in, runs, peeks or snoozes while pixel tiles cover and reveal the page. Recording a payment drops a coin on his head.
- **Stays calm:** amounts and form fields, because people need to read and check them.
- **Character:** sprites move in chunky `steps()`; controls use the `--spring` curves.
- **Switched off:** page changes become a short fade, with Pochi standing still.

## Sound
None today. This is a description, not a ban. If sound is added, give it a visible switch.

## Photos
None. Everything is pixel art drawn for the app. A photo would need a reason to break that world.

## Voice
Friendly, short and exact, with a little Filipino warmth. Pochi can be playful, but the money sentences stay plain. Say what happened and what to do next, and never shame someone for owing.

> You're all settled up. Nothing left to pay right now.

## Directions explored
| Concept | Look | Outcome |
|---|---|---|
| Earlier Pochi | Smoother drawing, side view, green hat | Replaced by the current pixel Pochi. Reason not recorded |

## Known issues
Seen on 2026-12-26, not fixed:
- On a phone, the **Log in** button is below the first screen (about 890px down at 390px wide).
- On a phone, the login screen's **Animations** switch is below the first screen (about 1,050px down at 390px wide).
- Stars and clouds sit behind text placed directly on the sky, and can look like stray marks or punctuation.
- On the login screen, the line under the form almost touches the panel.
- Nine colors in the component styles are written directly instead of using tokens.
