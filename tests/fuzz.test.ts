// One fuzz test, two sizes: seconds in the normal test run, and the same file nightly with
// FUZZ_MATCHES=10000 and a fresh FUZZ_SEED. A failure prints the seed that reproduces it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verify } from '../src/net/replay.ts';
import { balanceRoster, botsData, tuning } from '../tools/data.ts';
import { runBotMatch } from '../tools/match.ts';

const matches = Number(process.env.FUZZ_MATCHES ?? 60);
const firstSeed = Number(process.env.FUZZ_SEED ?? 5000);

test(`fuzz: ${matches} chaos matches end, stay whole numbers and replay`, () => {
  const tables = Object.keys(tuning.tables);
  const rivals = ['chaos', ...balanceRoster()];
  for (let index = 0; index < matches; index++) {
    const seed = firstSeed + index;
    const table = tables[index % tables.length];
    const rival = rivals[index % rivals.length];
    const label = `seed ${seed} table ${table} chaos v ${rival}`;
    let result;
    try {
      const seats: [string, string] =
        index % 2 === 0 ? ['chaos/silver', `${rival}/silver`] : [`${rival}/silver`, 'chaos/silver'];
      result = runBotMatch(tuning, botsData, table, seed, seats);
    } catch (error) {
      assert.fail(`${label}: ${String(error)}`);
    }
    assert.ok(result.winner === 0 || result.winner === 1, `${label}: no winner`);
    assert.ok(result.rounds <= tuning.tables[table].maxRounds, `${label}: too many rounds`);
    for (const record of result.log) {
      if (record.t === 'ev' && record.e === 'reveal') {
        assert.ok(
          record.pours.every((amount) => Number.isInteger(amount) && amount >= 0),
          label,
        );
      }
    }
    const verified = verify(result.log, tuning);
    assert.ok(verified.ok, `${label}: ${verified.ok ? '' : verified.detail}`);
  }
});
