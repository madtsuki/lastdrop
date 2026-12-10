# Lastdrop: event → sound map

Every sim event a player would notice. A row without a sound or a visual twin is a gap. All sounds
are synthesised in `src/audio/audio.ts`; ids are the method or event that plays them.

**Shared-device rule (pass and play, and online).** The other player is in the room, or in an
online room very likely is (two phones side by side). Only a match against a bot counts as
private. Nothing audible or haptic may follow the amount in the cup: the rows marked _private only_ are silent and still
there: the turn is silent until the flask is set down. `withinEarshot` and `pourFeedback` in
`src/audio/feedback.ts` decide it; `tests/feedback.test.ts` pins it for every level change.

| Event (sim)                    | Sound id                 | Priority | Variation                               | Mine vs theirs                                     | Pan  | Visual twin                                     | Haptic (phone)       |
| ------------------------------ | ------------------------ | -------- | --------------------------------------- | -------------------------------------------------- | ---- | ----------------------------------------------- | -------------------- |
| cup rises (own mask)           | `pour` hiss, bright      | low      | filter opens as the cup fills           | own only; _private only_                           | none | liquid rises, flask tilts, ml readout           | none                 |
| cup falls (own mask)           | `pour` hiss, dull        | low      | lower filter                            | own only; _private only_                           | none | liquid falls, flask rights itself, ml readout   | none                 |
| level crosses 10 ml (own mask) | `pour` detent tick       | low      | pitch rises with the level              | own only; _private only_                           | none | cup marks, ml readout                           | 4 ms; _private only_ |
| `round_start`                  | two rising notes         | normal   | none                                    | same for both                                      | none | "Round n" banner, timer bar fills               | none                 |
| last 3 seconds of the window   | `clock`                  | high     | the last tick is higher and longer      | own turn only                                      | none | timer bar turns to the alert colour, seconds    | none                 |
| `lock`                         | thud and click           | normal   | none                                    | own only (the other's set-down is never signalled) | none | flask upright, "Set down" tag, button disabled  | 20 ms                |
| `all_in`                       | two low drops            | high     | none                                    | own only; _private only_                           | none | flask meter empty, "0 ml left"                  | none                 |
| reveal, before the cups        | `drumroll` 0.9 s         | high     | swells; same length whatever was poured | same for both                                      | none | "Cups up…" banner, screens still down           | none                 |
| `reveal` won                   | rising chord             | high     | none                                    | bright; on a shared device always this one         | none | winner's cup glows with rays, pip fills, banner | 60 ms                |
| `reveal` lost                  | falling pair             | high     | none                                    | low                                                | none | the other cup glows, banner with both amounts   | 25 ms                |
| `reveal` tie                   | open fifth               | normal   | none                                    | same for both                                      | none | "A tie" banner, no pip                          | 25 ms                |
| `match_point`                  | three-note alert         | high     | none                                    | same notes; the words differ                       | none | banner naming the counter-action                | none                 |
| `win` (mine / theirs)          | rising run / falling run | high     | none                                    | own bright, other low; shared device: bright       | none | result screen: title, score, reason             | none                 |
| `report`                       | none                     | UI       | none                                    | own only                                           | none | toast "Report saved"                            | none                 |
| UI select / back               | none yet                 | UI bus   | none                                    | none                                               | none | button states                                   | none                 |

Gaps: no UI sounds; no panning (the two seats sit left and right and could pan); no pitch
variation on repeated cues; the lost and tie reveals buzz the same length.

## Buses and mix

Master → pour (the hiss) and cue (everything else, one oscillator per note). One
volume slider on master (default 80%). No voice caps: the longest cue is the drumroll, about 20
short notes. No ducking. No mono option (every sound is already centred). The pour bus is hushed
when a turn ends and when a match stops. Sound is not muted in a hidden tab yet.

## Music

None yet. If added it must obey the shared-device rule: it may follow the score and the round,
never the cup.
