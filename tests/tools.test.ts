import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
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
  replayRender,
  replaySeek,
  tuneSweep,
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
  assert.match(await call('replay_load', { log: golden }), /ok\\?": ?true/);
  await client.close();
});

const SMALL = ['rookie', 'miser', 'shark'];

test('session: a sweep changes the number it is told to, on matched seeds', () => {
  const rows = tuneSweep({
    param: 'tables.shot.flaskUnits',
    values: [30000, 60000],
    games: 2,
    table: 'shot',
  });
  assert.deepEqual(
    rows.map((row) => row.value),
    [30000, 60000],
  );
  assert.ok(rows.every((row) => row.report.matches > 0 && Array.isArray(row.missed)));
  // a smaller flask is a different game: the two reports cannot be the same
  assert.notDeepEqual(rows[0].report, rows[1].report);
  assert.throws(() => tuneSweep({ param: 'tables.shot.nothing', values: [1] }), /tuning/);
});

test('session: replay render draws frames of the loaded replay to PNG files', async () => {
  const dir = scratch();
  replayLoad({ dir, log: golden });
  const files = await replayRender({ dir, from: 60, to: 120, every: 60 });
  assert.equal(files.length, 2);
  for (const file of files) {
    assert.match(file, /t\d{6}\.png$/);
    assert.ok(statSync(file).size > 5000, file);
    assert.equal(readFileSync(file).subarray(1, 4).toString(), 'PNG');
  }
});

test('cli: tournament, sweep and render run from the command line; a wrong verb is an error', async () => {
  const dir = scratch();
  const run = (line: string): Promise<string> => runCli([...line.split(' '), '--dir', dir]);
  const tournament = JSON.parse(
    await run(`bots tournament --roster ${SMALL.join(',')} --games 2 --table shot --seed 5`),
  ) as { report: { matches: number; bots: Array<{ bot: string }> }; targets: unknown[] };
  assert.equal(tournament.report.matches, SMALL.length * SMALL.length * 2);
  assert.deepEqual(tournament.report.bots.map((row) => row.bot).sort(), [
    'miser/silver',
    'rookie/silver',
    'shark/silver',
  ]);
  assert.ok(tournament.targets.length > 0);
  const sweep = JSON.parse(
    await run(
      'tune sweep --param tables.shot.flaskUnits --range 30000,60000 --games 1 --table shot',
    ),
  ) as Array<{ value: number; best: { bot: string } }>;
  assert.deepEqual(
    sweep.map((row) => row.value),
    [30000, 60000],
  );
  assert.match(sweep[0].best.bot, /\/silver$/);
  await run(`replay load ${golden}`);
  const frames = JSON.parse(await run('replay render --from 90')) as string[];
  assert.equal(frames.length, 1);
  assert.ok(statSync(frames[0]).size > 5000);
  await assert.rejects(run('match frobnicate'), /unknown verb/);
  assert.match(await runCli(['--help']), /match new/);
});

test('mcp: seek, diff, render, tournament and sweep answer as tools', async () => {
  const dir = scratch();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(dir);
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    const content = result.content as Array<{ type: string; text?: string }>;
    return content.map((part) => part.text ?? '').join('\n');
  };
  await call('replay_load', { log: golden });
  assert.match(await call('replay_seek', { tick: 200 }), /tick 200/);
  assert.match(await call('replay_seek', { tick: 200, as: '0', format: 'json' }), /"v": ?"slot"/);
  assert.match(await call('replay_diff', { logA: golden, logB: golden }), /"same": ?true/);
  const other = path.join(goldenDir, 'counter-drought.ndjson');
  assert.match(await call('replay_diff', { logA: golden, logB: other }), /"same": ?false/);
  const frames = await call('replay_render', { from: 90 });
  assert.match(frames, /t000090\.png/);
  const tournament = await call('bots_tournament', { roster: SMALL, games: 1, table: 'shot' });
  assert.match(tournament, /"matches": ?9/);
  assert.match(tournament, /bestBotWinRate/);
  const sweep = await call('tune_sweep', {
    param: 'tables.shot.flaskUnits',
    values: [30000, 60000],
    games: 1,
    table: 'shot',
  });
  assert.match(sweep, /"value": ?30000/);
  assert.match(sweep, /"value": ?60000/);
  const bad = await client.callTool({ name: 'replay_seek', arguments: { tick: -1 } });
  assert.equal(bad.isError, true);
  await client.close();
});
