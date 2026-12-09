# Map audit: the tables (Counter, Shot, Cellar)

Commit: none yet (working tree, tuning v2) · Date: 2026-12-09

Lastdrop has no geometry. Its maps are tables in `data/tuning.json`: a flask, a cup, a target and
a round cap. Both seats get the same flask and cup, so every table is symmetric by construction.
The sections of the template that measure space are answered with what replaces them.

## Identity

| Table   | Signature (a sentence a player would say) | Landmark                             | Lean                   |
| ------- | ----------------------------------------- | ------------------------------------ | ---------------------- |
| Counter | "First to five on a litre"                | 3⅓ full cups in the flask for 5 wins | Score 70%, drought 29% |
| Shot    | "Three rounds, no time to be clever"      | 2.4 full cups for 3 wins             | Score 81%              |
| Cellar  | "The long one: seven, and it gets dry"    | 5 full cups for 7 wins               | Score 74%, drought 25% |

## ASCII

```text
LASTDROP counter  tick 272  round 3/12  (god view)
seat 0  wins 2  flask 500.0 ml [##########..........]  cup 100.0 ml [#######.............]  locked
seat 1  wins 1  flask 646.0 ml [#############.......]  cup 124.0 ml [########............]  locked
legend: ~ rounded to the reveal grain; W won, L lost, T tie; * round won, o open
legend: mask L<ml> holds the cup at that many ml; +LOCK sets down (LOCK=1, REPORT=2, level<<2)
```

(The shape of `npm run cli -- match observe`; numbers illustrative.)

## Travel

Not applicable: nothing moves. The equivalent is **budget per needed win**:

| Table   | Flask ml | Cup ml | Wins needed | ml per needed win | Full cups in a flask | Rounds cap |
| ------- | -------- | ------ | ----------- | ----------------- | -------------------- | ---------- |
| Counter | 1000     | 300    | 5           | 200               | 3.33                 | 12         |
| Shot    | 600      | 250    | 3           | 200               | 2.4                  | 7          |
| Cellar  | 1500     | 300    | 7           | 214               | 5                    | 16         |

A flask always holds fewer full cups than the wins needed, so nobody can win by filling to the rim
every round.

## Ways in

Not applicable: there are no defended objects. The equivalent is ways to end, and every table can
end every way (score, drought, cap, reserve, coin); the goldens cover all five.

## Results (bots; n per slice stated)

Silver tier, nine bots round-robin, one seed, tuning v2.

| Table   | n    | Win shares (score / drought / cap / reserve / coin) | Median rounds | Comeback | First round → win | Seat 0 / z   |
| ------- | ---- | --------------------------------------------------- | ------------- | -------- | ----------------- | ------------ |
| Counter | 1215 | 69.9 / 29.0 / 0.2 / 0.7 / 0.2 %                     | 7             | 0.561    | 0.571             | 49.2% / −0.5 |
| Shot    | 1215 | 81.1 / 17.3 / 0.2 / 0.5 / 0.9 %                     | 4             | 0.395    | 0.635             | 51.7% / 1.2  |
| Cellar  | 1215 | 73.6 / 24.5 / 0.8 / 1.0 / 0.1 %                     | 10            | 0.591    | 0.540             | 48.4% / −1.1 |

No heatmaps: there is no space. Stuck time is zero by rule (a round ends itself).

## Readability

- Object kinds per station: a flask, a cup, a flask meter, score pips, two captions.
- Visible on a phone and a TV in under a second: not checked on either device.

## Problems and edits

| Problem (as a number)                                               | Edit                                                                                           | Expected effect                 | Tried at n | Result |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------- | ---------- | ------ |
| Best bot wins 77% (Counter), 81% (Shot), 76% (Cellar); target ≤ 70% | Not chosen. Candidates: a counter-personality that punishes sitting out; a smaller cup on Shot | Warden and Magpie under 70%     | not tried  | open   |
| Shot: first round → win 0.635; target ≤ 0.62                        | Not chosen. Candidate: 4 wins of 9 rounds                                                      | A lost first round matters less | not tried  | open   |
