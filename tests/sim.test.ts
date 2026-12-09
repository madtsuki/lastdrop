import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shownPour } from '../src/sim/observe.ts';
import { LOCK, REPORT, VALID_BITS, cutMask, levelOf, makeMask } from '../src/sim/bits.ts';
import { hashText } from '../src/sim/hash.ts';
import { rngBelow, rngNext, rngSeed } from '../src/sim/rng.ts';
import { createState, hashState, step, type State } from '../src/sim/sim.ts';
import { tuning } from '../tools/data.ts';
import { spikeHashes } from '../tools/spike-run.ts';
import { atPour, playRound, run, world } from './helpers.ts';

test('PCG32 matches the reference vectors (seed 42, stream 54)', () => {
  const rng = rngSeed(42, 54);
  const got = [0, 0, 0, 0, 0, 0].map(() => rngNext(rng).toString(16));
  assert.deepEqual(got, ['a15c02b7', '7b47f409', 'ba1d3330', '83d2f293', 'bfa4784b', 'cbed606e']);
});

test('rngBelow stays in range', () => {
  const rng = rngSeed(7, 1);
  for (let count = 0; count < 2000; count++) {
    const value = rngBelow(rng, 7);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 7);
  }
});

test('xxHash64 matches the reference vectors', () => {
  assert.equal(hashText(''), 'ef46db3751d8e999');
  assert.equal(hashText('a'), 'd24ec4f1a98c6e5b');
  assert.equal(hashText('abc'), '44bc2cf5ad770999');
  assert.equal(hashText('Nobody inspects the spammish repetition'), 'fbcea83c8a378bf1');
});

test('the same seed and inputs give the same hashes, run twice', () => {
  const first = spikeHashes(tuning, 99, 6000);
  const second = spikeHashes(tuning, 99, 6000);
  assert.deepEqual(first, second);
  assert.equal(new Set(first).size, first.length);
});

test('a mask is cut to its valid bits and carries a level', () => {
  assert.equal(cutMask(0xffffff), VALID_BITS);
  assert.equal(levelOf(makeMask(150, LOCK)), 150);
  assert.equal(makeMask(150, LOCK) & LOCK, LOCK);
  assert.equal(levelOf(makeMask(99999)), 1023);
  assert.equal(levelOf(makeMask(-5)), 0);
});

test('the fuller cup takes the round', () => {
  const { state, world: tableWorld } = atPour();
  const events = playRound(state, tableWorld, [120, 60]);
  const reveal = events.find((event) => event.e === 'reveal');
  assert.ok(reveal !== undefined && reveal.e === 'reveal');
  assert.deepEqual(reveal.pours, [12000, 6000]);
  assert.equal(reveal.winner, 0);
  assert.deepEqual([state.players[0].wins, state.players[1].wins], [1, 0]);
  assert.deepEqual([state.players[0].flask, state.players[1].flask], [88000, 94000]);
});

test('equal pours tie and nobody scores', () => {
  const { state, world: tableWorld } = atPour();
  const events = playRound(state, tableWorld, [80, 80]);
  const reveal = events.find((event) => event.e === 'reveal');
  assert.ok(reveal !== undefined && reveal.e === 'reveal');
  assert.equal(reveal.winner, -1);
  assert.deepEqual([state.players[0].wins, state.players[1].wins], [0, 0]);
});

test('until it is set down, a cup can be filled and poured back; nothing is lost', () => {
  const { state, world: tableWorld } = atPour();
  const full = tableWorld.table.flaskUnits;
  run(state, tableWorld, [makeMask(200), 0], 3);
  assert.deepEqual([state.players[0].cup, state.players[0].flask], [20000, full - 20000]);
  run(state, tableWorld, [makeMask(40), 0], 3);
  assert.deepEqual([state.players[0].cup, state.players[0].flask], [4000, full - 4000]);
  run(state, tableWorld, [makeMask(0), 0], 1);
  assert.deepEqual([state.players[0].cup, state.players[0].flask], [0, full]);
});

test('a cup holds no more than its rim, and no more than the flask has', () => {
  const { state, world: tableWorld } = atPour();
  run(state, tableWorld, [makeMask(1023), 0], 1);
  assert.equal(state.players[0].cup, tableWorld.table.cupUnits);
  state.players[1].flask = 2500;
  run(state, tableWorld, [0, makeMask(300)], 1);
  assert.deepEqual([state.players[1].cup, state.players[1].flask], [2500, 0]);
  const events = run(state, tableWorld, [0, makeMask(300, LOCK)], 1);
  assert.ok(events.some((event) => event.e === 'all_in' && event.slot === 1));
});

test('a locked seat cannot change its cup again in the same round', () => {
  const { state, world: tableWorld } = atPour();
  run(state, tableWorld, [makeMask(70, LOCK), 0], 1);
  run(state, tableWorld, [makeMask(250), 0], 30);
  assert.equal(state.players[0].cup, 7000);
  assert.equal(state.players[0].locked, 1);
});

test('when the window closes, the cups stand as they are', () => {
  const { state, world: tableWorld } = atPour();
  const events = run(state, tableWorld, [makeMask(90), makeMask(30)], tableWorld.pourWindowTicks);
  const reveal = events.find((event) => event.e === 'reveal');
  assert.ok(reveal?.e === 'reveal');
  assert.deepEqual(reveal.pours, [9000, 3000]);
});

test('a cup depends on nothing the other seat does', () => {
  const alone = atPour(5);
  const crowded = atPour(5);
  for (let tick = 0; tick < 200; tick++) {
    const mine = makeMask(tick % 90);
    step(alone.state, [mine, 0], alone.world);
    step(crowded.state, [mine, makeMask((tick * 7) % 300)], crowded.world);
  }
  assert.deepEqual(alone.state.players[0], crowded.state.players[0]);
});

function mirrored(state: State): State {
  const copy = JSON.parse(JSON.stringify(state)) as State;
  copy.players.reverse();
  for (const record of copy.history) {
    record.pours.reverse();
    record.winner = record.winner < 0 ? -1 : 1 - record.winner;
  }
  copy.winner = copy.winner < 0 ? -1 : 1 - copy.winner;
  return copy;
}

test('mirror test: swapping the seats swaps the result, tick for tick', () => {
  const tableWorld = world();
  const left = createState(31, tableWorld);
  const right = createState(31, tableWorld);
  const inputRng = rngSeed(31, 500);
  const masks = [0, 0];
  for (let tick = 0; tick < 4000 && left.phase !== 'over'; tick++) {
    for (let slot = 0; slot < 2; slot++) {
      if (rngBelow(inputRng, 10) === 0) {
        masks[slot] = rngBelow(inputRng, VALID_BITS + 1);
      }
    }
    step(left, masks, tableWorld);
    step(right, [masks[1], masks[0]], tableWorld);
    if (left.winReason === 'coin') {
      // a coin is the one thing a mirror cannot swap
      return;
    }
    assert.equal(hashState(mirrored(left)), hashState(right), `symmetry broke at tick ${tick}`);
  }
});

test("first to the table's wins takes the match by score", () => {
  const { state, world: tableWorld } = atPour(1, 'shot');
  let events = playRound(state, tableWorld, [40, 10]);
  events = events.concat(playRound(state, tableWorld, [40, 10]));
  assert.ok(events.some((event) => event.e === 'match_point' && event.slot === 0));
  events = playRound(state, tableWorld, [40, 10]);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, 0);
  assert.equal(state.winReason, 'score');
  assert.ok(events.some((event) => event.e === 'win'));
});

test('running dry hands the match to the seat with liquid left', () => {
  const { state, world: tableWorld } = atPour();
  // seat 0 fills its cup to the rim every round and wins them, but empties its flask doing it
  let rounds = 0;
  while (state.phase !== 'over' && rounds < 12) {
    playRound(state, tableWorld, [300, 20]);
    rounds += 1;
  }
  assert.equal(state.players[0].flask, 0);
  assert.equal(state.winReason, 'drought');
  assert.equal(state.winner, 1);
  assert.ok(state.players[0].wins > state.players[1].wins, 'the dry seat was ahead on rounds');
});

test('an empty flask sets itself down so the round does not wait', () => {
  const { state, world: tableWorld } = atPour();
  state.players[0].flask = 0;
  const events = run(state, tableWorld, [0, 0], 1);
  assert.ok(events.some((event) => event.e === 'lock' && event.slot === 0));
});

test('out of rounds: most rounds, then the fuller flask, then a seeded coin', () => {
  const tableWorld = world('shot');
  const byReserve = createState(3, tableWorld);
  for (let round = 0; round < tableWorld.table.maxRounds; round++) {
    // one tie where seat 0 spends more, then nothing: level on rounds, seat 1 has more left
    playRound(byReserve, tableWorld, round === 0 ? [50, 50] : [0, 0]);
  }
  assert.equal(byReserve.winReason, 'coin', 'equal pours leave equal flasks, so a coin decides');
  const again = createState(3, tableWorld);
  for (let round = 0; round < tableWorld.table.maxRounds; round++) {
    playRound(again, tableWorld, round === 0 ? [50, 50] : [0, 0]);
  }
  assert.equal(again.winner, byReserve.winner, 'the coin is part of the replay');

  const uneven = createState(3, tableWorld);
  playRound(uneven, tableWorld, [60, 30]);
  playRound(uneven, tableWorld, [10, 30]);
  for (let round = 2; round < tableWorld.table.maxRounds; round++) {
    playRound(uneven, tableWorld, [0, 0]);
  }
  assert.equal(uneven.players[0].wins, uneven.players[1].wins);
  assert.equal(uneven.winReason, 'reserve');
  assert.equal(uneven.winner, uneven.players[0].flask > uneven.players[1].flask ? 0 : 1);
});

test('the report bit emits one event per press, not per tick held', () => {
  const { state, world: tableWorld } = atPour();
  const events = run(state, tableWorld, [REPORT, 0], 5);
  assert.equal(events.filter((event) => event.e === 'report').length, 1);
});

test('state stays whole numbers through a long random match', () => {
  const tableWorld = world('cellar');
  const state = createState(8, tableWorld);
  const inputRng = rngSeed(8, 9);
  const masks = [0, 0];
  while (state.phase !== 'over') {
    for (let slot = 0; slot < 2; slot++) {
      if (rngBelow(inputRng, 15) === 0) {
        masks[slot] = rngBelow(inputRng, VALID_BITS + 1);
      }
    }
    step(state, masks, tableWorld);
  }
  for (const player of state.players) {
    for (const value of [player.flask, player.cup, player.wins]) {
      assert.ok(Number.isInteger(value) && value >= 0);
    }
  }
});

test('a dry flask loses only the rounds the other flask can still pay for', () => {
  const { state, world: tableWorld } = atPour();
  // seat 0 wins three rounds at the rim and a fourth pour empties it; seat 1 is left with 1 ml
  playRound(state, tableWorld, [250, 249]);
  playRound(state, tableWorld, [250, 249]);
  playRound(state, tableWorld, [250, 249]);
  playRound(state, tableWorld, [250, 252]);
  assert.equal(state.phase, 'over');
  assert.deepEqual([state.players[0].wins, state.players[1].wins], [3, 1]);
  assert.equal(state.players[1].flask, 100);
  // one drop buys one more round: 3 against 2, so the dry seat still wins
  assert.equal(state.winner, 0);
  assert.equal(state.winReason, 'drought');
});

test('the other cup is never shown on the wrong side of your own', () => {
  assert.equal(shownPour(1400, 1200, 1000), 2000);
  assert.equal(shownPour(400, 0, 1000), 1000);
  assert.equal(shownPour(1100, 1200, 1000), 1000);
  assert.equal(shownPour(1900, 2000, 1000), 1000);
  assert.equal(shownPour(13300, 4000, 1000), 13000);
  assert.equal(shownPour(1200, 1200, 1000), 1000);
});
