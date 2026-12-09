import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogRecord } from '../src/net/log.ts';
import { Replayer, firstDivergence, stateAt, verify } from '../src/net/replay.ts';
import { hashState } from '../src/sim/sim.ts';
import { tuning } from '../tools/data.ts';
import { goldens } from './helpers.ts';

function golden(name: string): LogRecord[] {
  const found = goldens().find((entry) => entry.name.startsWith(name));
  assert.ok(found !== undefined);
  return found.records;
}

const records = golden('counter-sprinter-v-warden');

test('a good log verifies and says how much it checked', () => {
  const result = verify(records, tuning);
  assert.ok(result.ok);
  assert.ok(result.checked > 10);
});

test('header: a log with no usable header fails', () => {
  const result = verify(records.slice(1), tuning);
  assert.ok(!result.ok && result.reason === 'header');
});

test('version: another sim version or tuning fails unless any version is allowed', () => {
  const header = { ...records[0], sim: '9.9.9+abc' } as LogRecord;
  const result = verify([header, ...records.slice(1)], tuning);
  assert.ok(!result.ok && result.reason === 'version');
  assert.ok(verify([header, ...records.slice(1)], tuning, { anyVersion: true }).ok);
  const otherTuning = { ...records[0], tuning: 'xxh64:0000000000000000' } as LogRecord;
  const tuned = verify([otherTuning, ...records.slice(1)], tuning);
  assert.ok(!tuned.ok && tuned.reason === 'version');
});

test('hash: a changed input or a changed hash line fails at its tick', () => {
  const tampered = records.map((record) =>
    record.t === 'hash' && record.tick === 300 ? { ...record, h: '0000000000000000' } : record,
  );
  const result = verify(tampered, tuning);
  assert.ok(!result.ok && result.reason === 'hash');
  assert.match(result.detail, /tick 300/);
  // one more millilitre in the first committed cup changes every state after it
  const firstLock = records.findIndex(
    (record) => record.t === 'input' && record.b > 3 && (record.b & 1) === 1,
  );
  const nudged = records.map((record, index) =>
    index === firstLock && record.t === 'input' ? { ...record, b: record.b + 4 } : record,
  );
  const second = verify(nudged, tuning);
  assert.ok(!second.ok && second.reason === 'hash');
});

test('hash: an end line naming the wrong winner fails', () => {
  const wrong = records.map((record) =>
    record.t === 'end' ? { ...record, winner: 1 - record.winner } : record,
  );
  const result = verify(wrong, tuning);
  assert.ok(!result.ok && result.reason === 'hash');
});

test('trailing: derived lines past the end of the replay fail', () => {
  const end = records.at(-1);
  assert.ok(end !== undefined && end.t === 'end');
  const extra: LogRecord = { t: 'hash', tick: end.tick + 60, h: 'ffffffffffffffff' };
  const result = verify([...records, extra], tuning);
  assert.ok(!result.ok && result.reason === 'trailing');
});

test('unchecked: a log with a header and nothing to check fails', () => {
  const result = verify([records[0]], tuning);
  assert.ok(!result.ok && result.reason === 'unchecked');
  const noDerived = records.filter((record) => record.t === 'header' || record.t === 'input');
  const second = verify(noDerived.slice(0, 3), tuning);
  assert.ok(!second.ok && second.reason === 'unchecked');
});

test('seeking through a snapshot gives the same state as replaying from the start', () => {
  const long = golden('cellar-magpie-v-closer');
  assert.ok(long.some((record) => record.t === 'snap'));
  const fromStart = new Replayer(long, tuning);
  fromStart.runTo(900);
  assert.equal(hashState(stateAt(long, tuning, 900)), hashState(fromStart.state));
});

test('diff: identical logs do not diverge; a changed input diverges where it lands', () => {
  assert.equal(firstDivergence(records, records, tuning), null);
  const firstLock = records.findIndex(
    (record) => record.t === 'input' && record.b > 3 && (record.b & 1) === 1,
  );
  const input = records[firstLock];
  assert.ok(input.t === 'input');
  const changed = records.map((record, index) =>
    index === firstLock && record.t === 'input' ? { ...record, b: record.b + 4 } : record,
  );
  const divergence = firstDivergence(records, changed, tuning);
  assert.ok(divergence !== null);
  assert.equal(divergence.tick, input.tick + 1);
});
