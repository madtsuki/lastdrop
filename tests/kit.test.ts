// The server kit (apps/server/kit): what every madtsuki game server shares. These tests hold the
// promises the playbook's server page makes.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { loadConfig } from '../apps/server/config.ts';
import { loadKitConfig } from '../apps/server/kit/env.ts';
import { createLogger } from '../apps/server/kit/log.ts';
import { startServer, type RunningServer } from '../apps/server/server.ts';
import { OnlineRoom } from '../src/net/online.ts';
import { tuningHash } from '../src/sim/world.ts';
import { SIM_VERSION } from '../src/version.ts';
import { tuning } from '../tools/data.ts';

const DEFAULTS = { service: 'game', version: '1.2.3', commit: 'abc1234', port: 4000 };

async function serverWith(env: NodeJS.ProcessEnv): Promise<RunningServer> {
  return startServer({
    ...loadConfig(env),
    port: 0,
    staticDir: path.join(tmpdir(), 'lastdrop-no-static'),
    logDir: mkdtempSync(path.join(tmpdir(), 'lastdrop-test-')),
  });
}

test('settings: defaults when unset or empty; telemetry, proxy trust and debug routes are off', () => {
  const config = loadKitConfig({ PORT: '', TRUST_PROXY: '', LOG_LEVEL: '' }, DEFAULTS);
  assert.equal(config.port, 4000);
  assert.equal(config.shutdownGraceMs, 20_000);
  assert.equal(config.trustProxy, false);
  assert.equal(config.telemetry.enabled, false);
  assert.equal(config.adminToken, '');
  assert.equal(loadKitConfig({ TRUST_PROXY: 'true' }, DEFAULTS).trustProxy, true);
  assert.equal(loadKitConfig({ TRUST_PROXY: '0' }, DEFAULTS).trustProxy, false);
});

test('settings: a value that is not allowed stops the start and names the setting', () => {
  const bad: Record<string, string> = {
    PORT: 'abc',
    SHUTDOWN_GRACE_SECONDS: '-4',
    TRUST_PROXY: 'yes',
    LOG_LEVEL: 'loud',
    OTEL_TRACES_SAMPLE_RATE: '7',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'not a url',
    OTEL_EXPORTER_OTLP_HEADERS: 'broken',
    OTEL_METRIC_EXPORT_INTERVAL: '0',
  };
  for (const [name, value] of Object.entries(bad)) {
    assert.throws(
      () => loadKitConfig({ [name]: value }, DEFAULTS),
      (error: Error) => error.message.startsWith('bad settings') && error.message.includes(name),
      `${name}=${value}`,
    );
  }
  // the game's own limits go through the same schemas
  for (const name of ['MAX_ROOMS', 'LOG_RETENTION_DAYS', 'MESSAGES_PER_10S', 'HEARTBEAT_MS']) {
    for (const value of ['0', '-1', 'Infinity', 'many']) {
      assert.throws(() => loadConfig({ [name]: value }), new RegExp(name), `${name}=${value}`);
    }
  }
  assert.equal(loadConfig({ MAX_ROOMS: '' }).maxRooms, 200);
});

test('settings: the collector address may be pasted with a signal path, and headers are decoded', () => {
  const { telemetry } = loadKitConfig(
    {
      OTEL_ENABLED: '1',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example/v1/traces',
      OTEL_EXPORTER_OTLP_HEADERS: 'x-key=a%20b,other=1',
      OTEL_TRACES_SAMPLE_RATE: '0.25',
    },
    DEFAULTS,
  );
  assert.equal(telemetry.enabled, true);
  assert.equal(telemetry.endpoint, 'https://collector.example');
  assert.deepEqual(telemetry.headers, { 'x-key': 'a b', other: '1' });
  assert.equal(telemetry.sampleRate, 0.25);
});

test('logs: an address, a name or a note never reaches a line, wherever it is put', async () => {
  const lines: string[] = [];
  const log = await createLogger({ ...loadKitConfig({ LOG_LEVEL: 'info' }, DEFAULTS) }, (line) =>
    lines.push(line),
  );
  log.info(
    {
      address: '203.0.113.9',
      player: { name: 'Sam', ip: '203.0.113.9' },
      note: 'hello',
      table: 'shot',
    },
    'joined',
  );
  const text = lines.join('');
  assert.equal(lines.length, 1);
  assert.ok(!text.includes('203.0.113.9') && !text.includes('Sam') && !text.includes('hello'));
  const line = JSON.parse(text) as Record<string, unknown>;
  assert.equal(line.table, 'shot');
  assert.equal(line.service, 'game');
  assert.equal(line.msg, 'joined');
});

test('http: health, readiness, version and the guest identity answer; headers are set', async () => {
  const server = await serverWith({});
  const base = `http://localhost:${server.port}`;
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { ok: boolean }).ok, true);
    assert.equal((await fetch(`${base}/readyz`)).status, 200);
    const version = (await (await fetch(`${base}/version`)).json()) as Record<string, string>;
    assert.equal(version.service, 'lastdrop');
    const me = await fetch(`${base}/api/me`);
    assert.deepEqual(await me.json(), { kind: 'guest' });
    assert.equal(me.headers.get('cache-control'), 'no-store');
    assert.equal(me.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(me.headers.get('content-security-policy'), "frame-ancestors 'self'");
    assert.ok((me.headers.get('x-request-id') ?? '').length > 0);
    assert.equal((await fetch(`${base}/nothing-here`)).status, 404);
  } finally {
    await server.close();
  }
});

test('http: the frame rule is a setting, so a portal can be named', async () => {
  const server = await serverWith({ FRAME_ANCESTORS: "'self' https://portal.example" });
  try {
    const response = await fetch(`http://localhost:${server.port}/version`);
    assert.equal(
      response.headers.get('content-security-policy'),
      "frame-ancestors 'self' https://portal.example",
    );
  } finally {
    await server.close();
  }
});

test('debug routes do not exist without an admin token, and need it when there is one', async () => {
  const closed = await serverWith({});
  try {
    assert.equal((await fetch(`http://localhost:${closed.port}/debug/vars`)).status, 404);
  } finally {
    await closed.close();
  }
  const open = await serverWith({ ADMIN_TOKEN: 'correct-horse' });
  const base = `http://localhost:${open.port}`;
  try {
    assert.equal((await fetch(`${base}/debug/vars`)).status, 401);
    const wrong = await fetch(`${base}/debug/vars`, { headers: { authorization: 'Bearer nope' } });
    assert.equal(wrong.status, 401);
    const right = await fetch(`${base}/debug/vars`, {
      headers: { authorization: 'Bearer correct-horse' },
    });
    assert.equal(right.status, 200);
    const vars = (await right.json()) as Record<string, unknown>;
    assert.equal(vars.rooms, 0);
    assert.equal(typeof vars.rssBytes, 'number');
    const profile = await fetch(`${base}/debug/profile?seconds=1`, {
      headers: { authorization: 'Bearer correct-horse' },
    });
    assert.equal(profile.status, 200);
    assert.ok(Array.isArray(((await profile.json()) as { nodes: unknown[] }).nodes));
  } finally {
    await open.close();
  }
});

test('draining: not ready, no new rooms, matches in play get the grace, then it closes', async () => {
  const server = await serverWith({});
  const base = `http://localhost:${server.port}`;
  const url = `ws://localhost:${server.port}/ws`;
  const hash = tuningHash(tuning);
  const host = new OnlineRoom(url, 'p_0000000000000201', hash, []);
  const guest = new OnlineRoom(url, 'p_0000000000000202', hash, []);
  const { code } = await host.enter({ table: 'shot' });
  await guest.enter({ code });

  const started = Date.now();
  const drained = server.drain(1_200);
  const ready = await fetch(`${base}/readyz`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { ok: false, reason: 'draining' });
  // liveness is a different question: the process is fine, so nothing should restart it
  assert.equal((await fetch(`${base}/healthz`)).status, 200);

  const late = new WebSocket(url);
  const refusal = await new Promise<string>((resolve) => {
    late.on('open', () =>
      late.send(
        JSON.stringify({
          t: 'create',
          table: 'shot',
          pid: 'p_0000000000000203',
          sim: SIM_VERSION,
          tuning: hash,
        }),
      ),
    );
    late.on('message', (data) => resolve(String(data)));
  });
  assert.deepEqual(JSON.parse(refusal), { t: 'error', code: 'busy' });

  await drained;
  const waited = Date.now() - started;
  assert.ok(waited >= 1_100 && waited < 3_000, `waited the grace for the match (${waited} ms)`);
  host.close();
  guest.close();
  await assert.rejects(fetch(`${base}/healthz`));
});

test('draining: a server with nothing in play stops at once', async () => {
  const server = await serverWith({});
  const started = Date.now();
  await server.drain(5_000);
  assert.ok(Date.now() - started < 1_000);
});

test('the kit stands alone: it imports packages and its own files, nothing of the game', () => {
  const folder = fileURLToPath(new URL('../apps/server/kit/', import.meta.url));
  for (const file of readdirSync(folder)) {
    const source = readFileSync(path.join(folder, file), 'utf8');
    for (const match of source.matchAll(/from '([^']+)'|import\('([^']+)'\)/g)) {
      const target = match[1] ?? match[2] ?? '';
      assert.ok(
        !target.startsWith('..') && !target.includes('lastdrop'),
        `${file} imports ${target}`,
      );
      assert.ok(!/\bconsole\./.test(source), `${file} uses console`);
    }
  }
});
