import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retain } from '../src/client/logs.ts';

const DAY = 24 * 60 * 60 * 1000;

test('device logs: past their age go first, then the oldest beyond the count', () => {
  const now = 100 * DAY;
  const logs = [
    { savedAt: now - 20 * DAY, text: 'too old' },
    ...[1, 2, 3, 4, 5, 6, 7].map((days) => ({ savedAt: now - days * DAY, text: `d${days}` })),
  ];
  const kept = retain(logs, now);
  assert.deepEqual(
    kept.map((log) => log.text),
    ['d1', 'd2', 'd3', 'd4', 'd5'],
  );
});
