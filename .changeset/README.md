# Changesets

Every player-visible change ships with a changeset: run `npx changeset`, pick `lastdrop`, choose
patch or minor, and describe the change the way a player reads release notes. A pull request that
changes nothing a player would notice adds an empty one (`npx changeset --empty`).

Merged changesets collect in a "Release" pull request that bumps the version and writes
`CHANGELOG.md`. Merging that pull request tags `vX.Y.Z`, and the release workflow builds and
publishes from the tag.

Write for players: "Jumps forgive late presses", not "add coyote counter to walkerControl". If the
change re-baselines golden replays, say why in the commit, not here.
