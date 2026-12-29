# Design: Tropang Pochi

Status: in use. The 3D look was approved and built in 0.2.0 (2026-12-28). It replaced the pixel look and kept the same layouts.

## Brief
- **Client:** private groups of friends (a barkada). The owner sets up the accounts.
- **Audience:** members of that group, mostly on their phones, sometimes on laptops
- **Main job:** see what you owe, then record what you paid
- **Should feel:** warm, playful, clear about money
- **Should not feel:** like a bank, a spreadsheet or a debt collector

## The idea
Settling up with friends is a cozy toy-like 3D game. Pochi the capybara guides you through a pine meadow at dusk, where bills are chunky, glossy blocks, progress is a bar of gold, and even the moon is a coin with a paw print.

**The one memorable thing:** Pochi. He reacts to what you do and carries you from page to page.

## Room to be creative
**Keep these:**
1. Pochi, with his green hat, paw coin, sprout and green bag.
2. The dusk pine meadow behind every screen.
3. Chunky rounded blocks: a plum ink outline and a solid, visible side.
4. Plain, exact money. Amounts are always written out and easy to read.

**Everything else is a starting point.** If a rule below stands in the way of a better idea, suggest the idea and change the rule.

## Color
Main tokens; the full set is in `src/styles/tokens.css`. The palette comes from Pochi himself: green and gold, brighter than before.

| Token | Value | Use |
|---|---|---|
| `--sky-top` / `--sky-mid` / `--sky-low` | `#123b40` / `#1b5a57` / `#2f7a67` | Sky. White text sits on it, so it can't go lighter |
| `--pine-900` | `#17433f` | Dark panels, page-change tiles |
| `--mint-100` / `--mint-50` | `#eef7e3` / `#fbfdf4` | Paper panels / cards and light text |
| `--outline` | `#41202f` | Plum ink around every block |
| `--cocoa` / `--cocoa-2` | `#41202f` / `#65434a` | Text on paper / secondary text |
| `--gold` | `#fcc751` | Main action, coins, progress, Paid, focus ring |
| `--gold-text` | `#7f4a10` | Gold-toned text on paper. `--gold-deep` is only for the sides of blocks |
| `--teal` | `#287a61` | Second action, Active |
| `--berry` | `#c0355a` | Overdue and errors |

Component styles use tokens only. The select arrow is the exception, because a data URI can't read them.
On the sky, use `--mint-50` for text. `--mint-200`, `--gold-hi` and `--berry-hi` get too faint near the horizon.

Status always has an icon and a word as well as a color, so it works for people who can't tell the colors apart.

## Type
| Role | Font | How it's used |
|---|---|---|
| Display | Baloo 2 | Headings, labels, buttons, tabs, tags |
| Text | M PLUS Rounded 1c | Body text and all amounts |

- Amounts use the text font at weight 800 with `tabular-nums`, even inside a heading.
- Paying for someone else is always the quieter button: smaller, and green beside the gold **Pay my share**. The final review names the person in its heading.
- Amounts never break mid-number. One that doesn't fit moves to its own row.
- Headings on the sky get an ink edge (`--text-edge`).

## Layout
- One column up to 1080px wide, centered over the fixed meadow. Forms gain a summary column at 960px.
- Spacing uses `--s1` to `--s9`, all multiples of 4px. Outlines are drawn 3px wide inside 4px of reserved room.
- Three levels of depth: meadow, raised panels, floating dialogs.
- The bottom of each page stays clear so the hills show.

## Signature elements
| Element | What it's for |
|---|---|
| Pochi (`Pochi.tsx`) | Guide and feedback: blinks, hops, cheers, shakes, worries. Rendered in Blender; every face of a pose shares one outline |
| Speech box | Pochi tells you what you owe, typed out on the dashboard |
| Gold plate | Names the current group on the speech box and opens the Groups page. Long names are cut short, never wrapped |
| Pochi's tour | Tapping his portrait offers a silent video of the real screens. He stands in a caption band below them, so he never covers what he explains |
| Block button | Rises on hover and presses down into its base. A small highlight makes it look glossy |
| Focus ring | A gold band with an ink line outside it, so it shows on paper and on sky. Set through `--ring` |
| Coin meter | Ten segments showing how much of a bill is recorded. Decorative, since the amounts are written beside it |
| Icons (`icons.tsx`) | Coin, scroll and pay box are rendered pictures. The rest are smooth shapes in the text color |
| Paw coin | Logo, browser tab icon, moon, hat badge, and the reward when a payment is recorded |

## Motion
- **Alive on its own:** Pochi blinks, the login island floats, clouds sway in the side gutters, a few stars twinkle.
- **Answers the visitor:** buttons spring, cards are dealt in when a tab changes, and Pochi hops when custom shares add up and shakes on errors.
- **The big moment:** Pochi's page changes. He drops in, runs, peeks or snoozes while square tiles cover and reveal the page. After a login his hat coin gives a short glint. Recording a payment drops a coin that fades just above his sprout, so it never looks like a second badge.
- **Stays calm:** amounts and form fields, because people need to read and check them.
- **Character:** Pochi moves smoothly and his faces swap instantly; controls use the `--spring` curves.
- **Switched off:** page changes become a short fade, with Pochi standing still.

## Sound
None today. This is a description, not a ban. If sound is added, give it a visible switch.

## Photos
None. Everything is rendered or drawn for the app. A photo would need a reason to break that world.

## Voice
Friendly, short and exact, with a little Filipino warmth. Pochi can be playful, but the money sentences stay plain. Say what happened and what to do next, and never shame someone for owing.

> You're all settled up. Nothing left to pay right now.

## Directions explored
| Concept | Look | Outcome |
|---|---|---|
| Pixel look (0.1.0) | Pixel Pochi, pixel font, square blocks | Replaced by the 3D look in 0.2.0. Members found it hard to read |
| Earlier Pochi | Smoother drawing, side view, green hat | Replaced by the pixel Pochi. Reason not recorded |

## Known issues
- On a phone, the **Log in** button is below the first screen (about 890px down at 390px wide).
- On a phone, the login screen's **Animations** switch is below the first screen (about 1,050px down at 390px wide).
- On a phone, **Invite** and **Disable** sit under the group's name, because both don't fit beside it.
- The tour shows the screens as they were in 0.3.0. Run `npm run tour:render` when they change.
- On desktop details, amounts near ₱100,000,000.00 make the **Everyone's share** table scroll sideways.
