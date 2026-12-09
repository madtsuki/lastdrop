# Lastdrop

A two-player bluffing duel. Each player has a flask that is never refilled and a cup. Every round
both fill their cup at the same time, hidden from each other; the fuller cup takes the round.
First to five rounds wins. Pour too much and you run dry; pour too little and you lose the round.

Play a bot, pass one device between two people, or play online in a room.

## How to play

- **Drag anywhere** on the table: up to fill your cup, down to pour some back. Arrow keys, the
  mouse wheel and a gamepad stick do the same.
- **Set down** when you are happy. Nothing is spent until you do. Enter or Space also sets down.
- When both cups are down they are revealed. You see your rival's cup to the nearest 10 ml and
  never their flask.
- A match ends at five rounds won (three on Quick shot, seven on Cellar), when a flask runs dry,
  or when the rounds run out.

## Run it

Node 22 or later.

```sh
npm install
npm run dev       # the game on http://localhost:5310
npm run server    # the room server on :3210, for online play (the dev server proxies /ws to it)
```

`npm run build` writes `dist/`; `npm run server` then serves the built game and the rooms from one
port.

### Docker

One image holds the built game and the room server, on one port:

```sh
docker build -t lastdrop .
docker run -p 3210:3210 -v lastdrop-data:/data lastdrop    # http://localhost:3210
```

Match logs and reports go to `/data`. Behind a reverse proxy set `TRUST_PROXY=1`.

### Releases

Every player-visible change carries a changeset. On main, the `version` workflow keeps a "Release"
pull request open; merging it tags `vX.Y.Z`, and the `release` workflow builds the image, smoke-tests
it, pushes it to `ghcr.io/madtsuki/lastdrop` and writes the GitHub release from `CHANGELOG.md`.

## Commands

| Command                                                       | What it does                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                                                 | The game with hot reload, port 5310                                                                                      |
| `npm run server`                                              | Room server and static files, port 3210 (`PORT`, `LOG_DIR`, `LOG_RETENTION_DAYS`…)                                       |
| `npm run cli -- help`                                         | The agent CLI: `match new / step / observe / act`, `replay load / seek / render / diff`, `bots tournament`, `tune sweep` |
| `npm run mcp`                                                 | The same verbs as an MCP server over stdio                                                                               |
| `npm test`                                                    | Unit, replay, golden, fuzz, bot, authority, server, tools and strings tests                                              |
| `npm run test:browser`                                        | Every golden replayed in headless Chromium, plus one headless render                                                     |
| `npm run test:fuzz`                                           | The fuzz file alone; `FUZZ_MATCHES=10000` for a long run                                                                 |
| `npm run spike`                                               | The determinism spike: 10,000 ticks on Node and Chromium, hashes compared                                                |
| `npm run golden:rebaseline -- --reason "…"`                   | Rewrite the golden replays after a deliberate sim change                                                                 |
| `npm run strings:pseudo`                                      | Regenerate the `en-XA` pseudo-locale                                                                                     |
| `npm run typecheck`, `npm run format`, `npm run format:check` | Static checks and Prettier                                                                                               |
| `npm run changeset`                                           | Write release notes for a change                                                                                         |

Playing from a terminal:

```sh
npm run cli -- match new --table counter --seed 7 --slots human,bot:shark/gold
npm run cli -- match step --ticks 30
npm run cli -- match act --slot 0 --level 140 --lock
npm run cli -- match step --ticks 200
npm run cli -- match observe --as 0
```

## Where things are

`docs/GDD.md` is the design; `AGENTS.md` is how the game is built and the rules for changing it;
`docs/CHECKLIST.md` is what is done and what is not. The simulation is `src/sim/` (pure, integer,
deterministic); every gameplay number is in `data/tuning.json`.
