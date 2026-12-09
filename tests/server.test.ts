import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { loadConfig } from '../apps/server/config.ts';
import { startServer } from '../apps/server/server.ts';
import { parseLog } from '../src/net/log.ts';
import type { ClientMessage, ServerMessage } from '../src/net/protocol.ts';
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

  constructor() {
    this.socket = new WebSocket(`ws://localhost:${server.port}/ws`);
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

async function seated(pidA = 'p_00000000000000a1', pidB = 'p_00000000000000b2') {
  const first = new Client();
  await first.opened();
  first.send({ t: 'create', table: 'shot', ...hello(pidA) });
  const room = await first.expect('room');
  const second = new Client();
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
  first.send({ t: 'pour', changes: [{ tick: open.view.tick, b: makeMask(40, LOCK) }] });
  second.send({ t: 'pour', changes: [{ tick: open.view.tick, b: makeMask(20, LOCK) }] });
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
