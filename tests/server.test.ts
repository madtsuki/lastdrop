import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { loadConfig, type ServerConfig } from '../apps/server/config.ts';
import { startServer, type ServerParts } from '../apps/server/server.ts';
import { parseLog } from '../src/net/log.ts';
import { OnlineRoom } from '../src/net/online.ts';
import type { ClientMessage, ServerMessage } from '../src/net/protocol.ts';
import type { RefereeNotice } from '../src/net/referee.ts';
import { verify } from '../src/net/replay.ts';
import { LOCK, makeMask } from '../src/sim/bits.ts';
import { tuningHash } from '../src/sim/world.ts';
import { SIM_VERSION } from '../src/version.ts';
import { tuning } from '../tools/data.ts';

let server: Awaited<ReturnType<typeof startServer>>;

before(async () => {
  server = await startServer({
    ...loadConfig({}),
    port: 0,
    staticDir: path.join(tmpdir(), 'lastdrop-no-static'),
    logDir: mkdtempSync(path.join(tmpdir(), 'lastdrop-test-')),
    leaverGraceMs: 150,
  });
});

after(async () => {
  await server.close();
});

class Client {
  private readonly queue: ServerMessage[] = [];
  private waiter: ((message: ServerMessage) => void) | null = null;
  readonly socket: WebSocket;
  closed = false;

  constructor(port: number = server.port) {
    this.socket = new WebSocket(`ws://localhost:${port}/ws`);
    this.socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (this.waiter !== null) {
        const waiter = this.waiter;
        this.waiter = null;
        waiter(message);
      } else {
        this.queue.push(message);
      }
    });
    this.socket.on('close', () => {
      this.closed = true;
    });
  }

  opened(): Promise<void> {
    return new Promise((resolve) => this.socket.once('open', () => resolve()));
  }

  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  raw(text: string): void {
    this.socket.send(text);
  }

  next(): Promise<ServerMessage> {
    const queued = this.queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  /** The next message of a kind, skipping peer notices. */
  async expect<Kind extends ServerMessage['t']>(
    ...kinds: Kind[]
  ): Promise<Extract<ServerMessage, { t: Kind }>> {
    for (;;) {
      const message = await this.next();
      if ((kinds as string[]).includes(message.t)) {
        return message as Extract<ServerMessage, { t: Kind }>;
      }
      assert.equal(message.t, 'peer', `unexpected ${JSON.stringify(message).slice(0, 120)}`);
    }
  }
}

const hello = (pid: string) => ({ pid, sim: SIM_VERSION, tuning: tuningHash(tuning) });

async function seated(
  pidA = 'p_00000000000000a1',
  pidB = 'p_00000000000000b2',
  port: number = server.port,
) {
  const first = new Client(port);
  await first.opened();
  first.send({ t: 'create', table: 'shot', ...hello(pidA) });
  const room = await first.expect('room');
  const second = new Client(port);
  await second.opened();
  second.send({ t: 'join', code: room.code, ...hello(pidB) });
  await second.expect('room');
  return { first, second, code: room.code };
}

test('a whole match online: both seats get the same verified log, and neither sees the other', async () => {
  const { first, second } = await seated();
  const pours = [250, 10];
  const logs: string[] = [];
  await Promise.all(
    [first, second].map(async (client, seat) => {
      for (;;) {
        const message = await client.expect('open', 'end');
        const text = JSON.stringify(message.view);
        assert.ok(!('players' in message.view), 'a seat is never sent the whole state');
        assert.deepEqual(Object.keys(message.view.opp), ['wins'], text.slice(0, 80));
        if (message.t === 'end') {
          logs[seat] = message.log;
          return;
        }
        client.send({
          t: 'pour',
          round: message.view.round,
          changes: [{ tick: message.view.tick, b: makeMask(pours[seat], LOCK) }],
        });
      }
    }),
  );
  assert.equal(logs[0], logs[1]);
  const result = verify(parseLog(logs[0]), tuning);
  assert.ok(result.ok, JSON.stringify(result));
  first.socket.close();
  second.socket.close();
});

test('refusals: a missing room, a full room, a different version', async () => {
  const { first, second, code } = await seated('p_00000000000000c3', 'p_00000000000000d4');
  const third = new Client();
  await third.opened();
  third.send({ t: 'join', code, ...hello('p_00000000000000e5') });
  assert.equal((await third.expect('error')).code, 'room_full');
  const lost = new Client();
  await lost.opened();
  lost.send({ t: 'join', code: 'ZZZZ', ...hello('p_00000000000000f6') });
  assert.equal((await lost.expect('error')).code, 'no_room');
  const old = new Client();
  await old.opened();
  old.send({ t: 'create', table: 'shot', ...hello('p_00000000000000a7'), sim: '0.0.1' });
  assert.equal((await old.expect('error')).code, 'version');
  for (const client of [first, second, third, lost, old]) {
    client.socket.close();
  }
});

test('hostile frames are refused and the room plays on', async () => {
  const { first, second } = await seated('p_00000000000000a8', 'p_00000000000000b9');
  const open = await first.expect('open');
  await second.expect('open');
  const bad = [
    'not json',
    '{"t":"pour"}',
    '{"t":"pour","changes":"all of it"}',
    '{"t":"pour","changes":[{"tick":-1,"b":4}]}',
    '{"t":"pour","changes":[{"tick":1,"b":99999999}]}',
    '{"t":"pour","changes":[{"tick":1,"b":4,"extra":true}]}',
    '{"t":"nonsense"}',
    '[]',
  ];
  for (const frame of bad) {
    first.raw(frame);
    assert.equal((await first.expect('error')).code, 'bad_message', frame);
  }
  // an honest pour still goes through after all that
  first.send({
    t: 'pour',
    round: open.view.round,
    changes: [{ tick: open.view.tick, b: makeMask(40, LOCK) }],
  });
  second.send({
    t: 'pour',
    round: open.view.round,
    changes: [{ tick: open.view.tick, b: makeMask(20, LOCK) }],
  });
  const next = await first.expect('open', 'end');
  const reveal = next.events.find((event) => event.e === 'reveal');
  assert.ok(reveal?.e === 'reveal');
  assert.equal(reveal.mine, 4000);
  assert.equal(reveal.winner, 'me');
  first.socket.close();
  second.socket.close();
});

test('a frame over the size cap closes the socket', async () => {
  const client = new Client();
  await client.opened();
  client.raw('x'.repeat(200_000));
  await new Promise((resolve) => client.socket.once('close', resolve));
  assert.equal(client.closed, true);
});

test('the log a client gets names no pid, so it cannot be used to take a seat', async () => {
  const { first, second } = await seated('p_00000000000000aa', 'p_00000000000000bb');
  let log = '';
  await Promise.all(
    [first, second].map(async (client, seat) => {
      for (;;) {
        const message = await client.expect('open', 'end');
        if (message.t === 'end') {
          log = message.log;
          return;
        }
        client.send({
          t: 'pour',
          round: message.view.round,
          changes: [{ tick: message.view.tick, b: makeMask(seat === 0 ? 250 : 5, LOCK) }],
        });
      }
    }),
  );
  assert.ok(!log.includes('p_00000000000000aa') && !log.includes('p_00000000000000bb'));
  assert.ok(verify(parseLog(log), tuning).ok);
  first.socket.close();
  second.socket.close();
});

test('when one player drops, only their cup is filled in; the one still here keeps pouring', async () => {
  const { first, second } = await seated('p_00000000000000cc', 'p_00000000000000dd');
  const open = await first.expect('open');
  await second.expect('open');
  second.socket.close();
  // longer than the leaver grace, far shorter than the round
  await new Promise((resolve) => setTimeout(resolve, 400));
  first.send({
    t: 'pour',
    round: open.view.round,
    changes: [{ tick: open.view.tick, b: makeMask(30, LOCK) }],
  });
  const next = await first.expect('open', 'end');
  const reveal = next.events.find((event) => event.e === 'reveal');
  assert.ok(reveal?.e === 'reveal');
  assert.equal(reveal.mine, 3000);
  assert.equal(reveal.oppShown, 0);
  first.socket.close();
});

/** Run `body` against a server of its own, with some settings changed. */
async function withServer(
  overrides: Partial<ServerConfig>,
  body: (port: number) => Promise<void>,
  parts: ServerParts = {},
): Promise<void> {
  const own = await startServer(
    {
      ...loadConfig({}),
      port: 0,
      staticDir: path.join(tmpdir(), 'lastdrop-no-static'),
      logDir: mkdtempSync(path.join(tmpdir(), 'lastdrop-test-')),
      ...overrides,
    },
    parts,
  );
  try {
    await body(own.port);
  } finally {
    await own.close();
  }
}

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

test('resume: a player who drops mid-round gets their seat and view back; a stranger does not', async () => {
  await withServer({ leaverGraceMs: 5000 }, async (port) => {
    const { first, second, code } = await seated('p_0000000000000101', 'p_0000000000000102', port);
    await first.expect('open');
    const before = await second.expect('open');
    second.socket.close();
    assert.deepEqual(await first.next(), { t: 'peer', state: 'left' });

    // someone who is not in the room cannot take the empty seat's place
    const stranger = new Client(port);
    await stranger.opened();
    stranger.send({ t: 'join', code, ...hello('p_0000000000000103') });
    assert.equal((await stranger.expect('error')).code, 'room_full');

    const back = new Client(port);
    await back.opened();
    back.send({ t: 'join', code, ...hello('p_0000000000000102') });
    assert.equal((await back.expect('room')).slot, 1);
    const again = await back.expect('open');
    assert.deepEqual(again.view, before.view);
    assert.deepEqual(await first.next(), { t: 'peer', state: 'back' });

    // and the round goes on from the returned seat
    first.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: before.view.tick, b: makeMask(10, LOCK) }],
    });
    back.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: before.view.tick, b: makeMask(60, LOCK) }],
    });
    const next = await back.expect('open', 'end');
    const reveal = next.events.find((event) => event.e === 'reveal');
    assert.ok(reveal?.e === 'reveal' && reveal.mine === 6000 && reveal.winner === 'me');
    for (const client of [first, stranger, back]) {
      client.socket.close();
    }
  });
});

/** Play a match to its end: seat 0 pours big, seat 1 small. */
async function playOut(clients: Client[]): Promise<void> {
  await Promise.all(
    clients.map(async (client, seat) => {
      for (;;) {
        const message = await client.expect('open', 'end');
        if (message.t === 'end') {
          return;
        }
        client.send({
          t: 'pour',
          round: message.view.round,
          changes: [{ tick: message.view.tick, b: makeMask(seat === 0 ? 250 : 5, LOCK) }],
        });
      }
    }),
  );
}

test('rematch: when both ask, a fresh match opens; a room plays no more than its cap', async () => {
  await withServer({ maxMatchesPerRoom: 2 }, async (port) => {
    const { first, second } = await seated('p_0000000000000111', 'p_0000000000000112', port);
    await playOut([first, second]);
    first.send({ t: 'rematch' });
    assert.deepEqual(await second.next(), { t: 'peer', state: 'rematch' });
    second.send({ t: 'rematch' });
    const [openFirst, openSecond] = await Promise.all([
      first.expect('open'),
      second.expect('open'),
    ]);
    assert.equal(openFirst.fresh, true);
    assert.equal(openFirst.view.round, 1);
    assert.deepEqual([openFirst.view.me.wins, openSecond.view.me.wins], [0, 0]);
    // put the opens back in line for the second match, then ask for a third
    first.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: openFirst.view.tick, b: makeMask(250, LOCK) }],
    });
    second.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: openSecond.view.tick, b: makeMask(5, LOCK) }],
    });
    await playOut([first, second]);
    first.send({ t: 'rematch' });
    assert.equal((await first.expect('error')).code, 'rate');
    first.socket.close();
    second.socket.close();
  });
});

test('deadline: a connected seat that stays silent is filled in when the round ends', async () => {
  await withServer({ roundAllowanceMs: 200 }, async (port) => {
    const { first, second } = await seated('p_0000000000000121', 'p_0000000000000122', port);
    const open = await first.expect('open');
    await second.expect('open');
    assert.equal(open.deadlineMs, 200);
    first.send({ t: 'pour', round: 1, changes: [{ tick: open.view.tick, b: makeMask(1, LOCK) }] });
    // seat 1 says nothing; the round still ends, and its cup is empty
    const next = await first.expect('open', 'end');
    const reveal = next.events.find((event) => event.e === 'reveal');
    assert.ok(reveal?.e === 'reveal');
    assert.deepEqual([reveal.mine, reveal.oppShown, reveal.winner], [100, 0, 'me']);
    first.socket.close();
    second.socket.close();
  });
});

test('a pour for a round already played is refused, and cannot stand in for the open round', async () => {
  await withServer({ roundAllowanceMs: 150 }, async (port) => {
    const { first, second } = await seated('p_0000000000000131', 'p_0000000000000132', port);
    const open = await first.expect('open');
    await second.expect('open');
    // nobody pours: round 1 is zero-filled and round 2 opens
    const second2 = await second.expect('open', 'end');
    const next = await first.expect('open', 'end');
    assert.equal(next.view.round, 2);
    first.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: open.view.tick, b: makeMask(200, LOCK) }],
    });
    assert.equal((await first.expect('error')).code, 'bad_message');
    first.send({ t: 'pour', round: 2, changes: [{ tick: next.view.tick, b: makeMask(30, LOCK) }] });
    second.send({
      t: 'pour',
      round: 2,
      changes: [{ tick: second2.view.tick, b: makeMask(10, LOCK) }],
    });
    const after = await first.expect('open', 'end');
    const reveal = after.events.find((event) => event.e === 'reveal');
    assert.ok(reveal?.e === 'reveal' && reveal.mine === 3000);
    first.socket.close();
    second.socket.close();
  });
});

test('rate limit: a flood is answered with `rate`, then the connection is closed', async () => {
  await withServer({ messagesPerTenSeconds: 5, rateStrikes: 3 }, async (port) => {
    const client = new Client(port);
    await client.opened();
    const codes: string[] = [];
    for (let frame = 0; frame < 5; frame++) {
      client.raw('{"t":"nonsense"}');
      codes.push((await client.expect('error')).code);
    }
    assert.deepEqual([...new Set(codes)], ['bad_message']);
    for (let frame = 0; frame < 3; frame++) {
      client.raw('{"t":"nonsense"}');
      assert.equal((await client.expect('error')).code, 'rate');
    }
    await new Promise((resolve) => client.socket.once('close', resolve));
    assert.equal(client.closed, true);
  });
});

test('a socket that takes no seat is closed; one that does is kept', async () => {
  await withServer({ unseatedMs: 120 }, async (port) => {
    const idle = new Client(port);
    const player = new Client(port);
    await Promise.all([idle.opened(), player.opened()]);
    player.send({ t: 'create', table: 'shot', ...hello('p_0000000000000141') });
    await player.expect('room');
    await new Promise((resolve) => idle.socket.once('close', resolve));
    await wait(100);
    assert.equal(idle.closed, true);
    assert.equal(player.closed, false);
    player.socket.close();
  });
});

test('the client reconnects by itself, keeps its seat, and sends its pour again', async () => {
  await withServer({ leaverGraceMs: 5000 }, async (port) => {
    const url = `ws://localhost:${port}/ws`;
    const hash = tuningHash(tuning);
    const mine = new OnlineRoom(url, 'p_0000000000000151', hash, [50, 100, 200]);
    const notices: RefereeNotice[] = [];
    mine.onNotice = (notice) => notices.push(notice);
    let failure = '';
    mine.onFailure = (code) => {
      failure = code;
    };
    const info = await mine.enter({ table: 'shot' });
    const rival = new Client(port);
    await rival.opened();
    rival.send({ t: 'join', code: info.code, ...hello('p_0000000000000152') });
    await rival.expect('room');
    const rivalOpen = await rival.expect('open');
    const open = await mine.nextRound();
    assert.equal(open.view.round, 1);

    // the pour goes out on a socket that is already going down, so the server never sees it
    const drop = (): void => (mine as unknown as { socket: WebSocket }).socket.close();
    drop();
    mine.send({ t: 'pour', round: 1, changes: [{ tick: open.view.tick, b: makeMask(70, LOCK) }] });
    const pending = mine.nextRound();
    await wait(400);
    assert.deepEqual(notices.slice(0, 2), ['reconnecting', 'reconnected']);

    rival.send({
      t: 'pour',
      round: 1,
      changes: [{ tick: rivalOpen.view.tick, b: makeMask(20, LOCK) }],
    });
    // the waiter from before the drop gets round 2, with the reveal of the pour that was resent
    const next = await pending;
    assert.equal(next.view.round, 2);
    const reveal = next.events.find((event) => event.e === 'reveal');
    assert.ok(reveal?.e === 'reveal' && reveal.mine === 7000 && reveal.winner === 'me');
    assert.equal(failure, '');
    mine.close();
    rival.socket.close();
  });
});

test('the client gives up when there is no way back, and says so once', async () => {
  const own = await startServer({
    ...loadConfig({}),
    port: 0,
    staticDir: path.join(tmpdir(), 'lastdrop-no-static'),
    logDir: mkdtempSync(path.join(tmpdir(), 'lastdrop-test-')),
  });
  const room = new OnlineRoom(
    `ws://localhost:${own.port}/ws`,
    'p_0000000000000161',
    tuningHash(tuning),
    [30, 30],
  );
  const failures: string[] = [];
  room.onFailure = (code) => failures.push(code);
  await room.enter({ table: 'shot' });
  await own.close();
  // how long two refused connections take depends on the machine, so wait for the report itself
  for (let waited = 0; failures.length === 0 && waited < 10_000; waited += 50) {
    await wait(50);
  }
  // and a little longer, to see that it is said only once
  await wait(300);
  assert.deepEqual(failures, ['connection']);
});

test('rooms per address: one address opens a few rooms and no more, until one of its rooms is gone', async () => {
  await withServer({ maxRoomsPerAddress: 2, emptyRoomMs: 50 }, async (port) => {
    const hosts: Client[] = [];
    for (const pid of ['p_00000000000000c1', 'p_00000000000000c2']) {
      const host = new Client(port);
      await host.opened();
      host.send({ t: 'create', table: 'shot', ...hello(pid) });
      await host.expect('room');
      hosts.push(host);
    }
    const third = new Client(port);
    await third.opened();
    third.send({ t: 'create', table: 'shot', ...hello('p_00000000000000c3') });
    assert.deepEqual(await third.expect('error'), { t: 'error', code: 'rate' });
    // joining is not opening: the cap does not keep a second player out of a room that exists
    hosts[0].socket.close();
    await wait(150);
    third.send({ t: 'create', table: 'shot', ...hello('p_00000000000000c3') });
    await third.expect('room');
    hosts[1].socket.close();
    third.socket.close();
  });
});

test('challenge: with one set, opening a room needs a good token and joining one does not', async () => {
  const asked: (string | undefined)[] = [];
  const challenge = {
    required: true,
    forPage: {
      provider: 'hcaptcha' as const,
      siteKey: 'site-key',
      scriptUrl: 'https://x.test/api.js',
    },
    passes: (token: string | undefined): Promise<boolean> => {
      asked.push(token);
      return Promise.resolve(token === 'good-token');
    },
  };
  await withServer(
    {},
    async (port) => {
      const page = await fetch(`http://localhost:${port}/api/challenge`);
      assert.deepEqual(await page.json(), challenge.forPage);
      const host = new Client(port);
      await host.opened();
      host.send({ t: 'create', table: 'shot', ...hello('p_00000000000000d1') });
      assert.deepEqual(await host.expect('error'), { t: 'error', code: 'challenge' });
      host.send({ t: 'create', table: 'shot', challenge: 'bad', ...hello('p_00000000000000d1') });
      assert.deepEqual(await host.expect('error'), { t: 'error', code: 'challenge' });
      host.send({
        t: 'create',
        table: 'shot',
        challenge: 'good-token',
        ...hello('p_00000000000000d1'),
      });
      const room = await host.expect('room');
      const guest = new Client(port);
      await guest.opened();
      guest.send({ t: 'join', code: room.code, ...hello('p_00000000000000d2') });
      await guest.expect('room');
      assert.deepEqual(asked, [undefined, 'bad', 'good-token']);
      host.socket.close();
      guest.socket.close();
    },
    { challenge },
  );
});
