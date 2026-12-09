import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '../tools/cli.ts';
import { createMcpServer } from '../tools/mcp.ts';
import {
  botsTournament,
  matchAct,
  matchNew,
  matchObserve,
  matchStep,
  replayDiff,
  replayLoad,
  replaySeek,
} from '../tools/session.ts';
import { goldenDir } from './helpers.ts';

const scratch = (): string => mkdtempSync(path.join(tmpdir(), 'lastdrop-tools-'));
const golden = path.join(goldenDir, 'counter-shark-v-miser.ndjson');

test('session: new, act, step and observe play a round from a human seat', async () => {
  const dir = scratch();
  matchNew({ dir, table: 'shot', seed: 7, slots: 'human,bot:rookie/silver' });
  matchStep({ dir, ticks: 30 });
  matchAct({ dir, slot: 0, level: 250, lock: true });
  const stepped = matchStep({ dir, ticks: 400 });
  const reveal = stepped.events.find((event) => event.e === 'reveal');
  assert.ok(reveal?.e === 'reveal');
  assert.equal(reveal.pours[0], 25000);
  const mine = await matchObserve({ dir, as: 0, format: 'json' });
  assert.ok(!mine.includes('"players"'));
  assert.match(await matchObserve({ dir, as: 'god', format: 'ascii' }), /legend/);
});

test('session: replay load verifies, seek observes, diff finds no divergence in one log', () => {
  const dir = scratch();
  const info = replayLoad({ dir, log: golden });
  assert.ok(info.verify.ok);
  assert.equal(info.table, 'counter');
  assert.ok(replaySeek({ dir, tick: 100 }).length > 0);
  assert.equal(replayDiff({ logA: golden, logB: golden }).same, true);
});

test('session: a tournament reports every bot', () => {
  const result = botsTournament({ table: 'shot', tier: 'silver', games: 2, seed: 1 });
  assert.ok(JSON.stringify(result).includes('warden/silver'));
});

test('cli: every match and replay verb runs from the command line', async () => {
  const dir = scratch();
  const run = (line: string): Promise<string> => runCli([...line.split(' '), '--dir', dir]);
  await run('match new --table shot --seed 3 --slots human,bot:miser/gold');
  await run('match step --ticks 30');
  await run('match act --slot 0 --level 120 --lock');
  assert.match(await run('match step --ticks 400'), /reveal/);
  assert.match(await run('match observe --as 0 --format ascii'), /legend/);
  assert.match(await run(`replay load ${golden}`), /"ok": ?true/);
  assert.ok((await run('replay seek 200')).length > 0);
  assert.match(await run(`replay diff ${golden} ${golden}`), /"same": ?true/);
  assert.match(readFileSync(path.join(dir, 'session.ndjson'), 'utf8'), /"t":"header"/);
});

test('mcp: the same verbs are offered as tools and play the same round', async () => {
  const dir = scratch();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(dir);
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, [
    'bots_tournament',
    'match_act',
    'match_new',
    'match_observe',
    'match_step',
    'replay_diff',
    'replay_load',
    'replay_render',
    'replay_seek',
    'tune_sweep',
  ]);
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    return JSON.stringify(result.content);
  };
  await call('match_new', { table: 'shot', seed: 3, slots: 'human,bot:miser/gold' });
  await call('match_step', { ticks: 30 });
  await call('match_act', { slot: 0, level: 120, lock: true });
  assert.match(await call('match_step', { ticks: 400 }), /reveal/);
  assert.match(await call('match_observe', { as: '0', format: 'ascii' }), /legend/);
  assert.match(await call('replay_load', { log: golden }), /ok/);
  await client.close();
});
