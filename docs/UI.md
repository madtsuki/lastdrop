# Lastdrop: UI

Rules: the playbook's ui.md. This file records this game's screens and how each lays out. Menus
and the HUD are React with Tailwind v4 and shadcn components (Base UI underneath) in
`src/client/`; the table is a PixiJS stage (`src/render/scene.ts`). Toasts are sonner.

## Screen inventory

| Screen              | Primary action                | Secondary                                     | Reference (in dialogs) | Opens from               |
| ------------------- | ----------------------------- | --------------------------------------------- | ---------------------- | ------------------------ |
| Main menu           | Play a bot                    | Two players, one device; Play online          | How to play; Options   | start                    |
| Bot setup           | Start                         | Table, rival, skill; Back                     | Rival blurb, inline    | Main menu                |
| Pass-and-play setup | Start                         | Table; Back                                   | none                   | Main menu                |
| Online lobby        | Create a room                 | Room code + Join; Back                        | Status line            | Main menu, `?room=`      |
| Waiting for rival   | (none: wait)                  | Back                                          | The room code          | Create a room            |
| Table (a turn)      | Set down                      | Drag anywhere; Quit; Report a problem         | Tip line; F1 overlay   | Start, Join              |
| Hand-off            | "I'm Player n. Start my pour" | none                                          | "Look away" line       | Pass and play, each turn |
| End of match        | Play again                    | Save match log; Back to menu                  | Score, reason, rounds  | Last reveal              |
| Options             | Done                          | Language, sound, text size, motion, vibration | none                   | Main menu                |
| How to play         | Got it                        | none                                          | Four rules             | Main menu                |

There is no pause (a round is 12 s and online play cannot pause) and no phone-controller screen.

## Layout per shape

| Screen    | Phone portrait                                                                    | Phone landscape                         | Desktop                               | TV          |
| --------- | --------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------- | ----------- |
| Main menu | One centred card, full width less 16 px, max 384 px                               | The same card, centred                  | The same card, centred                | Not checked |
| Table     | Stage above, HUD band below with safe-area padding; the two stations scale to fit | Stage and HUD the same; key hint hidden | Stations side by side, key hint shown | Not checked |
| Overlays  | Cover the whole table, content centred                                            | The same                                | The same                              | Not checked |

Checked by headless screenshots at 1100×760 and 900×700 only. Phone portrait and landscape have
not been walked on a device.

## Stability

Rows that change by mode, and how each stays in place (disabled, reserved height):

| Row                         | Modes that use it        | Behaviour elsewhere                                      |
| --------------------------- | ------------------------ | -------------------------------------------------------- |
| Tip line                    | every turn               | reserved height, empty                                   |
| Cup amount and seconds left | own turn                 | reserved height, non-breaking space                      |
| Set down                    | own turn                 | disabled, in place                                       |
| Header band on the stage    | round + timer, or banner | fixed 124 px band; one replaces the other                |
| Online status line          | connecting, errors       | reserved height, empty                                   |
| Result status line          | online rematch           | reserved height, empty                                   |
| Rival and skill selects     | bot setup                | absent in pass-and-play setup (a different screen title) |

Layout shift measured on the menu flow: not measured yet.

## Text length

Walked in the pseudo-locale (`en-XA`): not yet. The i18n test checks keys and placeholders, not
overflow. Labels with a hard limit, for translators:

| Label          | Limit          | Why                                         |
| -------------- | -------------- | ------------------------------------------- |
| `hud.lock`     | about 12 chars | One button beside the cup amount on a phone |
| `scene.header` | about 40 chars | One line in the stage header at phone width |
| `banner.*`     | about 30 chars | One line at banner size                     |
| `table.note`   | about 40 chars | One line inside a select trigger            |

## Preview

There is no live preview on the menu. The table itself is the real renderer; agents get frames
from the same renderer through `replay render` and `match observe --format png`.

## Menus (added with the home page rework)

- Every control in the menus is a shadcn component (`src/components/ui`): Button, Card, Badge, Tabs,
  Progress, Dialog, Select, Slider, Switch, Input, Separator. "Choose one" lists use `Choice`
  (`src/client/Choice.tsx`), an outline Button with `role="radio"`.
- Home page: hero, three ways to play, how a round works, the catch, and a footer link to the video
  the idea came from (`INSPIRATION_URL` in `src/client/content.ts`).
- Rival picker: nine cards with role and threat, and a detail card with three traits and how to beat
  it. Display data is `data/rivals.json`; threat comes from measured tournament win rates.
- Search and sharing: title, description, Open Graph and Twitter tags, `VideoGame` JSON-LD and a
  `<noscript>` summary in `index.html`; `public/` holds the icon, manifest, `robots.txt` and
  `og.png`. A canonical URL and absolute `og:image` wait on a domain.
