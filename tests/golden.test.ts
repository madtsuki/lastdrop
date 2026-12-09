import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verify } from '../src/net/replay.ts';
import { tuning } from '../tools/data.ts';
import { goldens } from './helpers.ts';

const all = goldens();

for (const golden of all) {
  test(`golden ${golden.name} replays to every hash`, () => {
    const result = verify(golden.records, tuning);
    assert.ok(result.ok, result.ok ? '' : `${result.reason}: ${result.detail}`);
  });
}

test('the goldens cover every table and every way a match can end', () => {
  const tables = new Set<string>();
  const reasons = new Set<string>();
  for (const golden of all) {
    for (const record of golden.records) {
      if (record.t === 'header') {
        tables.add(record.table);
      } else if (record.t === 'end') {
        reasons.add(record.reason);
      }
    }
  }
  assert.deepEqual([...tables].sort(), Object.keys(tuning.tables).sort());
  assert.deepEqual([...reasons].sort(), ['cap', 'coin', 'drought', 'reserve', 'score']);
});
