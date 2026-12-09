import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBot } from '../src/ai/bot.ts';
import { Authority } from '../src/net/authority.ts';
import { verify } from '../src/net/replay.ts';
import { PourRecorder } from '../src/net/seat.ts';
import { LOCK, VALID_BITS, makeMask } from '../src/sim/bits.ts';
import { botsData, tuning } from '../tools/data.ts';
import { world } from './helpers.ts';

function twoHumans(seed = 4): Authority {
  return new Authority({
    world: world(),
    seed,
    transport: 'local',
    seats: [{ kind: 'human', pid: 'p_0000000000000001' }, { kind: 'human' }],
  });
}

/** Drag the cup up to a level against a seat's shadow, overshoot, come back, then set down. */
function recordPour(authority: Authority, slot: number, millilitres: number): PourRecorder {
  const recorder = new PourRecorder(authority.view(slot), authority.world);
  for (let level = 0; level <= millilitres + 20; level += 5) {
    recorder.press(makeMask(level));
  }
  recorder.press(makeMask(millilitres));
  recorder.press(makeMask(millilitres, LOCK));
  return recorder;
}

test('a new authority rests up to the first pour and shows each seat the round start', () => {
  const authority = twoHumans();
  const opening = authority.takeResult();
  assert.deepEqual(opening.events[0], [{ e: 'round_start', round: 1 }]);
  assert.equal(authority.view(0).phase, 'pour');
  assert.ok(authority.needs(0) && authority.needs(1) && !authority.ready());
});

test("a seat's private pour comes out exactly as the authority plays it", () => {
  const authority = twoHumans();
  authority.takeResult();
  for (let round = 0; round < 4 && !authority.over; round++) {
    const first = recordPour(authority, 0, 70 + round * 31);
    const second = recordPour(authority, 1, 150 - round * 23);
    authority.submit(0, first.changes);
    authority.submit(1, second.changes);
    const result = authority.resolve();
    const revealFirst = result.events[0].find((event) => event.e === 'reveal');
    const revealSecond = result.events[1].find((event) => event.e === 'reveal');
    assert.ok(revealFirst?.e === 'reveal' && revealSecond?.e === 'reveal');
    assert.equal(revealFirst.mine, first.cup);
    assert.equal(first.cup, (70 + round * 31) * 100);
    assert.equal(revealSecond.mine, second.cup);
    assert.equal(authority.view(0).me.flask, first.flask);
    assert.equal(authority.view(1).me.flask, second.flask);
  }
});

test("masks are bounded against the authority's own pour window", () => {
  const authority = twoHumans();
  const start = authority.tick;
  const windowTicks = authority.world.pourWindowTicks;
  const bad = [
    [{ tick: start - 1, b: 1 }],
    [{ tick: start + windowTicks, b: 1 }],
    [
      { tick: start + 5, b: 1 },
      { tick: start + 5, b: 0 },
    ],
    [{ tick: start + 0.5, b: 1 }],
    [{ tick: start, b: 1.5 }],
    Array.from({ length: windowTicks + 1 }, (_, index) => ({ tick: start + index, b: index % 2 })),
  ];
  for (const changes of bad) {
    assert.deepEqual(authority.submit(0, changes), { ok: false, reason: 'bad_inputs' });
  }
  assert.deepEqual(authority.submit(0, [{ tick: start, b: 0xffffff }]), { ok: true });
  assert.deepEqual(authority.submit(0, []), { ok: false, reason: 'not_needed' });
  assert.throws(() => authority.resolve(), /before every seat/);
});

test('an out-of-range mask is cut to valid bits before it reaches the log', () => {
  const authority = twoHumans();
  authority.submit(0, [{ tick: authority.tick, b: 0xffffff }]);
  authority.submit(1, []);
  authority.resolve();
  const masks = authority.log.flatMap((record) => (record.t === 'input' ? [record.b] : []));
  assert.ok(masks.length > 0 && masks.every((mask) => mask <= VALID_BITS));
});

test('a seat that hands in nothing pours nothing, and the match still ends', () => {
  const authority = twoHumans();
  let rounds = 0;
  while (!authority.over && rounds < 20) {
    authority.submit(0, recordPour(authority, 0, 30).changes);
    authority.submit(1, []);
    authority.resolve();
    rounds += 1;
  }
  assert.ok(authority.over);
  assert.equal(authority.view(0).winner, 'me');
  assert.equal(authority.view(0).winReason, 'score');
});

test('a human against a bot: the log replays, and markers and ids are in it', () => {
  const bot = createBot(botsData, 'shark/gold', 21, 1);
  const authority = new Authority({
    world: world(),
    seed: 21,
    transport: 'local',
    seats: [
      { kind: 'human', pid: 'p_00000000000000aa' },
      { kind: 'bot', bot: bot.id, driver: bot.act },
    ],
  });
  authority.marker('report', 0, 'x'.repeat(500));
  while (!authority.over) {
    assert.ok(!authority.needs(1), 'a bot seat never owes masks');
    authority.submit(0, recordPour(authority, 0, 110).changes);
    authority.resolve();
  }
  const verified = verify(authority.log, tuning);
  assert.ok(verified.ok);
  const header = authority.log[0];
  assert.ok(header.t === 'header');
  assert.deepEqual(header.players, [
    { slot: 0, kind: 'human', pid: 'p_00000000000000aa' },
    { slot: 1, kind: 'bot', bot: 'shark/gold' },
  ]);
  const marker = authority.log.find((record) => record.t === 'marker');
  assert.ok(marker?.t === 'marker' && marker.kind === 'report' && marker.note?.length === 280);
});
