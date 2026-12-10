// The server kit (apps/server/kit): what every madtsuki game server shares. These tests hold the
// promises the playbook's server page makes.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { loadConfig } from '../apps/server/config.ts';
import { CHALLENGE_PROVIDERS, createChallenge, type Post } from '../apps/server/kit/challenge.ts';
import { loadKitConfig } from '../apps/server/kit/env.ts';
import { createLogger } from '../apps/server/kit/log.ts';
import { startServer, type RunningServer } from '../apps/server/server.ts';
import { OnlineRoom } from '../src/net/online.ts';
import { tuningHash } from '../src/sim/world.ts';
import { SIM_VERSION } from '../src/version.ts';
import { tuning } from '../tools/data.ts';

const DEFAULTS = { service: 'game', version: '1.2.3', commit: 'abc1234', port: 4000 };

const NO_SITE = path.join(tmpdir(), 'lastdrop-no-static');

/** A built game small enough to read: a page, a file with a hash in its name and one without. */
function builtSite(): string {
  const site = mkdtempSync(path.join(tmpdir(), 'lastdrop-site-'));
  mkdirSync(path.join(site, 'assets'));
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>game</title>');
  writeFileSync(path.join(site, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(path.join(site, 'sprite.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  return site;
}

async function serverWith(env: NodeJS.ProcessEnv, staticDir = NO_SITE): Promise<RunningServer> {
  return startServer({
    ...loadConfig(env),
    port: 0,
    staticDir,
    logDir: mkdtempSync(path.join(tmpdir(), 'lastdrop-test-')),
  });
}

test('settings: a bad number is the default, a flag is on only for 1 or true, telemetry is off', () => {
  const config = loadKitConfig(
    { PORT: 'abc', SHUTDOWN_GRACE_SECONDS: '-4', TRUST_PROXY: 'yes', LOG_LEVEL: 'loud' },
    DEFAULTS,
  );
  assert.equal(config.port, 4000);
  assert.equal(config.shutdownGraceMs, 20_000);
  assert.equal(config.trustProxy, false);
  assert.equal(config.logLevel, 'info');
  assert.equal(config.telemetry.enabled, false);
  assert.equal(config.adminToken, '');
  assert.equal(loadKitConfig({ TRUST_PROXY: 'true' }, DEFAULTS).trustProxy, true);
});

test('settings: a game names its own stop grace, the operator overrides it, a bad one is 20', () => {
  const long = { ...DEFAULTS, shutdownGraceSeconds: 240 };
  assert.equal(loadKitConfig({}, long).shutdownGraceMs, 240_000);
  assert.equal(loadKitConfig({ SHUTDOWN_GRACE_SECONDS: '30' }, long).shutdownGraceMs, 30_000);
  assert.equal(loadKitConfig({ SHUTDOWN_GRACE_SECONDS: '0' }, long).shutdownGraceMs, 240_000);
  assert.equal(
    loadKitConfig({}, { ...DEFAULTS, shutdownGraceSeconds: -1 }).shutdownGraceMs,
    20_000,
  );
});

test('settings: the collector address may be pasted with a signal path, and headers are decoded', () => {
  const { telemetry } = loadKitConfig(
    {
      OTEL_ENABLED: '1',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example/v1/traces',
      OTEL_EXPORTER_OTLP_HEADERS: 'x-key=a%20b,broken,other=1',
      OTEL_TRACES_SAMPLE_RATE: '7',
    },
    DEFAULTS,
  );
  assert.equal(telemetry.enabled, true);
  assert.equal(telemetry.endpoint, 'https://collector.example');
  assert.deepEqual(telemetry.headers, { 'x-key': 'a b', other: '1' });
  assert.equal(telemetry.sampleRate, 1);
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

test('the built game: unhashed files revalidate with 304, hashed ones are kept for good', async () => {
  const server = await serverWith({}, builtSite());
  const base = `http://localhost:${server.port}`;
  try {
    const first = await fetch(`${base}/sprite.svg`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-cache');
    const tag = first.headers.get('etag');
    assert.ok(tag, 'an unhashed file has no tag to check against');
    const again = await fetch(`${base}/sprite.svg`, { headers: { 'if-none-match': tag } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get('cache-control'), 'no-cache');
    assert.equal((await again.text()).length, 0);
    const page = await fetch(`${base}/room/ABCD`);
    assert.equal(page.status, 200);
    assert.ok(page.headers.get('etag'), 'the page has no tag');
    const hashed = await fetch(`${base}/assets/app-abc123.js`);
    assert.equal(hashed.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  } finally {
    await server.close();
  }
});

test('debug paths never answer with the page: 404 without a token, and for an unknown one', async () => {
  const site = builtSite();
  const closed = await serverWith({}, site);
  try {
    const response = await fetch(`http://localhost:${closed.port}/debug/vars`);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') ?? '', /json/);
  } finally {
    await closed.close();
  }
  const open = await serverWith({ ADMIN_TOKEN: 'correct-horse' }, site);
  try {
    const unknown = await fetch(`http://localhost:${open.port}/debug/nothing`, {
      headers: { authorization: 'Bearer correct-horse' },
    });
    assert.equal(unknown.status, 404);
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

test('challenge: off unless a known provider and both keys are set', async () => {
  const log = await createLogger(loadKitConfig({}, DEFAULTS));
  const sent: string[] = [];
  const post: Post = (url) => {
    sent.push(url);
    return Promise.resolve(Response.json({ success: false }));
  };
  const keys = { CHALLENGE_SITE_KEY: 'site', CHALLENGE_SECRET_KEY: 'secret' };
  const halves: NodeJS.ProcessEnv[] = [
    {},
    keys,
    { CHALLENGE_PROVIDER: 'turnstile', CHALLENGE_SITE_KEY: 'site' },
    { CHALLENGE_PROVIDER: 'turnstile', CHALLENGE_SECRET_KEY: 'secret' },
    { CHALLENGE_PROVIDER: 'captcha-nobody-made', ...keys },
  ];
  for (const env of halves) {
    const off = createChallenge(loadKitConfig(env, DEFAULTS), log, post);
    assert.equal(off.required, false, JSON.stringify(env));
    assert.deepEqual(off.forPage, { provider: null });
    assert.equal(await off.passes(undefined), true);
  }
  assert.equal(sent.length, 0, 'no challenge set: no provider is ever asked');
});

test('challenge: each provider is asked at its own address, with the token and never the address', async () => {
  const log = await createLogger(loadKitConfig({}, DEFAULTS));
  const sent: { url: string; type: string; body: Record<string, string> }[] = [];
  let answer: () => Response = () => Response.json({ success: true });
  const post: Post = (url, init) => {
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    sent.push({ url, type: new Headers(init.headers).get('content-type') ?? '', body });
    return Promise.resolve(answer());
  };
  for (const [name, provider] of Object.entries(CHALLENGE_PROVIDERS)) {
    const env = { CHALLENGE_PROVIDER: name, CHALLENGE_SITE_KEY: 'site', CHALLENGE_SECRET_KEY: 's' };
    const challenge = createChallenge(loadKitConfig(env, DEFAULTS), log, post);
    assert.equal(challenge.required, true);
    // the page is given the public key and where the widget is, and never the secret
    assert.deepEqual(challenge.forPage, {
      provider: name,
      siteKey: 'site',
      scriptUrl: provider.scriptUrl,
    });
    assert.equal(await challenge.passes(`token-${name}`), true);
    assert.deepEqual(sent.pop(), {
      url: provider.verifyUrl,
      type: 'application/x-www-form-urlencoded',
      body: { secret: 's', response: `token-${name}` },
    });
  }

  const keys = { CHALLENGE_SITE_KEY: 'site', CHALLENGE_SECRET_KEY: 'secret' };
  const turnstile = { CHALLENGE_PROVIDER: ' Turnstile ', ...keys };
  const challenge = createChallenge(loadKitConfig(turnstile, DEFAULTS), log, post);
  assert.equal(await challenge.passes(undefined), false);
  assert.equal(await challenge.passes(''), false);
  assert.equal(await challenge.passes('x'.repeat(8193)), false);
  assert.equal(sent.length, 0, 'a missing or oversized token is refused without asking');
  answer = () => Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] });
  assert.equal(await challenge.passes('token-1'), false);
  // the provider being down is not the game being down: the limits per address still hold
  answer = () => new Response('bad gateway', { status: 502 });
  assert.equal(await challenge.passes('token-2'), true);
  answer = () => {
    throw new Error('network');
  };
  assert.equal(await challenge.passes('token-3'), true);
});

test('challenge: an operator may point the verify call and the widget script somewhere else', async () => {
  const log = await createLogger(loadKitConfig({}, DEFAULTS));
  const sent: string[] = [];
  const post: Post = (url) => {
    sent.push(url);
    return Promise.resolve(Response.json({ success: true }));
  };
  const base = {
    CHALLENGE_PROVIDER: 'recaptcha',
    CHALLENGE_SITE_KEY: 'site',
    CHALLENGE_SECRET_KEY: 'secret',
  };
  const moved = createChallenge(
    loadKitConfig(
      {
        ...base,
        CHALLENGE_VERIFY_URL: 'https://www.recaptcha.net/recaptcha/api/siteverify',
        CHALLENGE_SCRIPT_URL: 'https://www.recaptcha.net/recaptcha/api.js',
      },
      DEFAULTS,
    ),
    log,
    post,
  );
  assert.deepEqual(moved.forPage, {
    provider: 'recaptcha',
    siteKey: 'site',
    scriptUrl: 'https://www.recaptcha.net/recaptcha/api.js',
  });
  await moved.passes('token');
  assert.deepEqual(sent, ['https://www.recaptcha.net/recaptcha/api/siteverify']);
  // an address that is not one is the provider's own, not a broken widget
  const typo = {
    ...base,
    CHALLENGE_VERIFY_URL: 'recaptcha.net',
    CHALLENGE_SCRIPT_URL: 'javascript:1',
  };
  const kept = createChallenge(loadKitConfig(typo, DEFAULTS), log, post);
  assert.deepEqual(kept.forPage, {
    provider: 'recaptcha',
    siteKey: 'site',
    scriptUrl: CHALLENGE_PROVIDERS.recaptcha.scriptUrl,
  });
});

test('http: the page can ask whether opening a room needs a challenge; by default it does not', async () => {
  const server = await serverWith({});
  try {
    const answer = await fetch(`http://localhost:${server.port}/api/challenge`);
    assert.deepEqual(await answer.json(), { provider: null });
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.equal(answer.headers.get('access-control-allow-origin'), '*');
  } finally {
    await server.close();
  }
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
