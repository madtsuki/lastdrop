import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalReferee, type LocalOptions, type ResumePoint } from '../src/client/local.ts';
import { parseSaved } from '../src/client/resume.ts';
import type { InputChange } from '../src/net/authority.ts';
import { LOCK, makeMask } from '../src/sim/bits.ts';
import { botsData } from '../tools/data.ts';
import { world } from './helpers.ts';

/** Fill to `level`, then set down a few ticks later. */
function pour(startTick: number, level: number): InputChange[] {
  return [
    { tick: startTick, b: makeMask(level) },
    { tick: startTick + 30, b: makeMask(level, LOCK) },
  ];
}

interface Played {
  referee: LocalReferee;
  points: Array<ResumePoint | null>;
}

function start(bot: string | null, resume?: ResumePoint): Played {
  const points: Array<ResumePoint | null> = [];
  const options: LocalOptions = {
    world: world(),
    botsData,
    bot,
    pid: 'test',
    resume,
    onProgress: (point) => points.push(point),
  };
  return { referee: new LocalReferee(options), points };
}

type Updates = Awaited<ReturnType<LocalReferee['next']>>;

/** Play `count` rounds on from `updates`, every seat pouring to about `level`. */
async function playRounds(
  referee: LocalReferee,
  from: Updates,
  count: number,
  level: number,
): Promise<Updates> {
  let updates = from;
  for (let round = 0; round < count; round++) {
    for (const slot of referee.seats) {
      const view = updates[slot].view;
      if (view.winner === null && view.me.flask > 0) {
        referee.submit(slot, pour(view.tick, level + slot));
      }
    }
    updates = await referee.next();
  }
  return updates;
}

/** The tick and state hash, without the bot's intent. */
function place(referee: LocalReferee): string {
  return referee.debug().split('  bot')[0];
}

for (const bot of [null, 'rookie/silver']) {
  const name = bot === null ? 'pass and play' : 'a bot match';
  test(`${name} resumed from its saved inputs is the same match at the same tick`, async () => {
    const first = start(bot);
    const firstAt = await playRounds(first.referee, await first.referee.next(), 2, 3);
    const point = first.points.at(-1);
    assert.ok(point);
    assert.equal(point.rounds.length, 2);
    // through JSON, as the page stores it
    const copy = JSON.parse(JSON.stringify(point)) as ResumePoint;
    const second = start(bot, copy);
    assert.equal(place(second.referee), place(first.referee));
    const secondAt = await second.referee.next();
    for (const slot of first.referee.seats) {
      assert.deepEqual(secondAt[slot].view, firstAt[slot].view);
    }
    // and it plays on the same way from there
    await playRounds(first.referee, firstAt, 1, 2);
    await playRounds(second.referee, secondAt, 1, 2);
    assert.equal(place(second.referee), place(first.referee));
  });
}

test('saved inputs that do not replay start a new match instead', () => {
  const bad: ResumePoint = { seed: 7, rounds: [[[{ tick: -5, b: 1 }], []]] };
  const played = start(null, bad);
  assert.deepEqual(played.points.at(-1)?.rounds, []);
});

test('a finished match leaves nothing to resume', async () => {
  const played = start(null);
  let updates = await played.referee.next();
  while (updates[0].view.winner === null) {
    for (const slot of played.referee.seats) {
      if (updates[slot].view.me.flask > 0) {
        played.referee.submit(slot, pour(updates[slot].view.tick, slot === 0 ? 6 : 1));
      }
    }
    updates = await played.referee.next();
  }
  assert.equal(played.points.at(-1), null);
});

test('only a saved match this build wrote is read back', () => {
  const saved = { build: 'a', table: 'counter', bot: null, point: { seed: 1, rounds: [] } };
  assert.deepEqual(parseSaved(JSON.stringify(saved), 'a'), saved);
  assert.equal(parseSaved(JSON.stringify(saved), 'b'), null);
  assert.equal(parseSaved(null, 'a'), null);
  assert.equal(parseSaved('{not json', 'a'), null);
  assert.equal(parseSaved(JSON.stringify({ ...saved, bot: 3 }), 'a'), null);
  const badRound = { ...saved, point: { seed: 1, rounds: [[[{ tick: 'x', b: 0 }], []]] } };
  assert.equal(parseSaved(JSON.stringify(badRound), 'a'), null);
});
