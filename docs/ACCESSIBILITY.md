# Lastdrop: options and accessibility

Saved per device (`localStorage`, `src/client/options.ts`), never in the sim or a match log.
Defaults follow the OS where it says something.

| Group    | Option                      | Values (default)                            | Covers                       | State                                                                                                                        |
| -------- | --------------------------- | ------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Audio    | Sound (master)              | 0–100 in steps of 5 (80)                    | XAG 105                      | Shipped. Separate effects / interface sliders: not yet                                                                       |
| Audio    | Mono                        | none                                        | XAG 105                      | Not needed: every sound is centred                                                                                           |
| Audio    | Sound captions              | none                                        | GAG visual cues for sounds   | Every sound has a visual twin (`docs/AUDIO.md`); no captions                                                                 |
| Visual   | Screen shake                | none                                        | XAG 117                      | The game has no shake                                                                                                        |
| Visual   | Reduce motion               | on / off (follows `prefers-reduced-motion`) | XAG 117/118; WCAG 2.3.1      | Shipped: cups snap, pauses shorten to 60%                                                                                    |
| Visual   | Palette                     | one                                         | GAG colour; XAG 103          | One palette on the blue–orange axis; alternatives not yet                                                                    |
| Visual   | Seat emblems                | always on                                   | Not by colour alone          | Shipped: Tide a ring, Ember a peak, on flask and score pips                                                                  |
| Visual   | Text size                   | Normal / Large / Larger (Normal)            | XAG 101                      | Shipped: 1×, 1.25×, 1.5×, menus and stage                                                                                    |
| Controls | Remap keys and buttons      | none                                        | GAG remapping; XAG 107       | Not yet. Two sets are built in (arrows or W/S; Enter or Space)                                                               |
| Controls | Hold or toggle              | none                                        | XAG 107; APX                 | Not needed: nothing is held. A drag can be many short drags; keys step                                                       |
| Controls | Stick dead zone             | fixed 0.2                                   | XAG 107                      | Not adjustable yet                                                                                                           |
| Controls | Vibration (phone)           | on / off (on)                               | XAG 110                      | Shipped. Always off for anything that follows the amount on a shared device                                                  |
| Assist   | Game speed (offline only)   | none                                        | GAG adjust speed; APX pacing | Not yet. The 12 s window is generous and nothing is lost when it closes                                                      |
| Assist   | Bot skill                   | Easy / Steady / Sharp (Steady)              | GAG difficulty               | Shipped, with nine rivals                                                                                                    |
| Menus    | Screen-reader announcements | tip line, statuses, toasts                  | XAG 106                      | `aria-live` regions on the tip, lobby and result status. The table is a canvas: the cup amount and seconds are also HUD text |

Every control works by pointer, keyboard and gamepad during a turn. Menus work by pointer and
keyboard (shadcn components manage focus in dialogs and selects); gamepad menus are not done.

## Colour check

| Pair                              | Normal ΔE    | Protan       | Deutan       | Tritan       | Greyscale               | Shape cue                          |
| --------------------------------- | ------------ | ------------ | ------------ | ------------ | ----------------------- | ---------------------------------- |
| Tide `#2f6fde` vs Ember `#ffb347` | not measured | not measured | not measured | not measured | lightness gap by design | ring vs peak emblem; left vs right |
| Seat vs alert `#ffe27a`           | not measured | not measured | not measured | not measured | not measured            | the alert is always text or a bar  |

Target: ΔE ≥ 10 in every column, or a shape cue. Text contrast ≥ 4.5:1. The seats were chosen on
the blue–orange axis with a lightness gap and each has a shape cue, so the rule holds by the
shape; the ΔE columns have not been computed.

## Flashes

No flash or blink. The winning cup's rays appear once and stay for the result (2 s). The timer bar
changes colour once under 25%.
