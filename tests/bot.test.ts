import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBot } from '../src/ai/bot.ts';
import { LOCK, makeMask } from '../src/sim/bits.ts';
import { eventsFor, viewFor, type SlotView } from '../src/sim/observe.ts';
import { createState, step } from '../src/sim/sim.ts';
import { buildWorld } from '../src/sim/world.ts';
import { balanceRoster, botsData, tuning } from '../tools/data.ts';
import { runBotMatch } from '../tools/match.ts';
import { runTournament } from '../tools/tournament.ts';
import { atPour, run } from './helpers.ts';

const REQUIRED_ROLES = [
  'economy',
  'hunter',
  'leaderkill',
  'runner',
  'controller',
  'defender',
  'opportunist',
  'gambler',
  'novice',
  'fuzzer',
];

test('the roster has every required role', () => {
  const roles = botsData.personalities.map((personality) => personality.role);
  for (const role of REQUIRED_ROLES) {
    assert.ok(roles.includes(role), `no bot for role ${role}`);
  }
});

test('a bot match is the same match for the same seed', () => {
  const first = runBotMatch(tuning, botsData, 'counter', 77, ['shark/gold', 'magpie/silver']);
  const second = runBotMatch(tuning, botsData, 'counter', 77, ['shark/gold', 'magpie/silver']);
  assert.deepEqual(first.log, second.log);
});

test("a seat's view is the same whatever the other seat is hiding", () => {
  const { state, world } = atPour(3);
  run(state, world, [makeMask(40), makeMask(90)], 50);
  const before = JSON.stringify(viewFor(state, world, 0));
  // change everything about seat 1 that seat 0 must not know
  state.players[1].cup += 1234;
  state.players[1].flask -= 4321;
  state.players[1].locked = 1;
  state.players[1].mask = makeMask(77);
  assert.equal(JSON.stringify(viewFor(state, world, 0)), before);
});

test("a seat is shown none of the other seat's pouring, and only a rounded cup at the reveal", () => {
  const { state, world } = atPour(3);
  const events = [];
  for (let tick = 0; tick < 400 && state.round === 1 && state.phase === 'pour'; tick++) {
    events.push(
      ...step(
        state,
        [makeMask(40, tick > 20 ? LOCK : 0), makeMask(133, tick > 60 ? LOCK : 0)],
        world,
      ),
    );
  }
  const shown = eventsFor(events, world, 0);
  assert.equal(shown.filter((event) => event.e === 'lock').length, 1);
  const reveal = shown.find((event) => event.e === 'reveal');
  assert.ok(reveal !== undefined && reveal.e === 'reveal');
  assert.equal(reveal.mine, 4000);
  assert.equal(reveal.oppShown, 13000);
  assert.equal(state.history[0].pours[1], 13300);
  assert.ok(!JSON.stringify(shown).includes('13300'));
});

test('a lower skill tier lands further from what it meant to pour', () => {
  const miss = (tier: string): number => {
    let total = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { state, world } = atPour(seed);
      const bot = createBot(botsData, `metronome/${tier}`, seed, 0);
      while (state.phase === 'pour' && state.round === 1) {
        step(state, [bot.act(viewFor(state, world, 0)), makeMask(0, LOCK)], world);
      }
      const meant = Math.trunc(world.table.flaskUnits / (world.table.winsToWin + 1));
      total += Math.abs(state.history[0].pours[0] - meant);
    }
    return total / 60;
  };
  assert.ok(miss('bronze') > miss('silver'));
  assert.ok(miss('silver') > miss('gold'));
});

test('bots use every verb: set-downs, all-ins and match points all happen', () => {
  const report = runTournament({
    tuning,
    botsData,
    table: 'counter',
    roster: balanceRoster(),
    tier: 'silver',
    games: 1,
    seed: 900,
  });
  assert.ok(report.eventAverages.lock > 1);
  assert.ok(report.eventAverages.reveal > 1);
  assert.ok(report.eventAverages.match_point > 0);
  assert.ok(report.eventAverages.all_in > 0);
  assert.ok(report.matches === balanceRoster().length ** 2);
});

test('an unknown bot id is refused', () => {
  assert.throws(() => createBot(botsData, 'nobody/silver', 1, 0));
  assert.throws(() => createBot(botsData, 'shark/platinum', 1, 0));
});

/** A player who knows only a rule of thumb about a bot and pours two grains over it. */
type Thumb = 'last' | 'recent' | 'average';

function ruleOfThumb(rule: Thumb): (view: SlotView) => number {
  let round = -1;
  let level = 0;
  return (view) => {
    if (view.phase !== 'pour' || view.me.locked === 1) {
      return 0;
    }
    if (round !== view.round) {
      round = view.round;
      const shown = view.history.map((entry) => entry.oppShown);
      const need = Math.max(1, view.table.winsToWin - view.me.wins);
      let guess = Math.trunc(view.me.flask / need);
      if (shown.length > 0) {
        const total = shown.reduce((sum, amount) => sum + amount, 0);
        const reads: Record<Thumb, number> = {
          last: shown[shown.length - 1],
          recent: Math.max(...shown.slice(-2)),
          average: Math.trunc(total / shown.length),
        };
        guess = reads[rule] + 2 * view.revealGrain;
      }
      // never the last step in the flask: going dry is how this player would lose
      const most = Math.min(view.table.cupUnits, view.me.flask - view.levelUnits);
      level = Math.max(0, Math.trunc(Math.min(guess, most) / view.levelUnits));
    }
    return makeMask(level, LOCK);
  };
}

function thumbWinRate(table: string, botId: string, rule: Thumb, matches: number): number {
  const tableWorld = buildWorld(tuning, table);
  let wins = 0;
  for (let seed = 1; seed <= matches; seed++) {
    const slot = seed % 2;
    const bot = createBot(botsData, botId, seed, 1 - slot);
    const player = ruleOfThumb(rule);
    const state = createState(seed, tableWorld);
    while (state.phase !== 'over') {
      const mine = player(viewFor(state, tableWorld, slot));
      const theirs = bot.act(viewFor(state, tableWorld, 1 - slot));
      step(state, slot === 0 ? [mine, theirs] : [theirs, mine], tableWorld);
    }
    wins += state.winner === slot ? 1 : 0;
  }
  return wins / matches;
}

// Before bots drew their margins and played against type, "two grains over its last pour" beat
// seven of the nine gold bots more than 97 times in 100. The limits here are what the bots hold
// to now, with room for the noise of 120 matches: 0.78 on Counter and Cellar, and 0.86 on Shot,
// where three wins decide a match and one read goes a long way.
const THUMB_LIMIT: Record<string, number> = { counter: 0.78, cellar: 0.78, shot: 0.86 };

for (const table of Object.keys(THUMB_LIMIT)) {
  test(`no gold bot on ${table} falls to a rule of thumb`, () => {
    for (const personality of botsData.personalities.filter((entry) => entry.inBalance)) {
      for (const rule of ['last', 'recent', 'average'] as const) {
        const rate = thumbWinRate(table, `${personality.id}/gold`, rule, 120);
        assert.ok(
          rate <= THUMB_LIMIT[table],
          `${personality.id} on ${table} loses ${rate} to "top its ${rule} pour"`,
        );
      }
    }
  });
}

test('a bot does not pour the same thing twice in the same spot', () => {
  // the same view, two seeds: a plan that came only from the view would match every time
  const different = botsData.personalities
    .filter((entry) => entry.inBalance)
    .filter((personality) => {
      const pours = new Set<number>();
      for (let seed = 1; seed <= 12; seed++) {
        const { state, world: tableWorld } = atPour(1);
        const bot = createBot(botsData, `${personality.id}/gold`, seed, 0);
        while (state.phase === 'pour' && state.round === 1) {
          step(state, [bot.act(viewFor(state, tableWorld, 0)), makeMask(0, LOCK)], tableWorld);
        }
        pours.add(state.history[0].pours[0]);
      }
      return pours.size >= 4;
    });
  assert.equal(different.length, botsData.personalities.filter((entry) => entry.inBalance).length);
});
