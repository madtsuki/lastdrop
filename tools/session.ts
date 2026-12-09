// The agent verbs. The CLI and the MCP server both call these functions and nothing else.
//
// A one-shot CLI keeps its match between processes as a log: the header and the inputs so far,
// rebuilt by replay on the next call. The only extra file is a small cursor (how far the match
// has been stepped, and the masks being held).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import diff from 'microdiff';
import { createBot, type Bot } from '../src/ai/bot.ts';
import {
  Recorder,
  parseLog,
  serializeLog,
  type HeaderPlayer,
  type LogRecord,
} from '../src/net/log.ts';
import {
  firstDivergence,
  readHeader,
  stateAt,
  verify,
  type VerifyResult,
} from '../src/net/replay.ts';
import { LOCK, cutMask, makeMask } from '../src/sim/bits.ts';
import { asciiGod, asciiSlot, godView, viewFor } from '../src/sim/observe.ts';
import type { GameEvent, State } from '../src/sim/sim.ts';
import { buildWorld, type World } from '../src/sim/world.ts';
import { botsData, balanceTargets, balanceRoster, tuning } from './data.ts';
import {
  checkTargets,
  runTournament,
  type TargetLine,
  type TournamentReport,
} from './tournament.ts';

export const DEFAULT_SESSION_DIR = '.lastdrop';

interface Cursor {
  tick: number;
  masks: [number, number];
}

interface ReplayCursor {
  log: string;
  tick: number;
}

export type ObserveAs = 'god' | 0 | 1;
export type ObserveFormat = 'json' | 'ascii' | 'png';

function sessionLogPath(dir: string): string {
  return path.join(dir, 'session.ndjson');
}

function cursorPath(dir: string): string {
  return path.join(dir, 'session.json');
}

function replayCursorPath(dir: string): string {
  return path.join(dir, 'replay.json');
}

/** Read a log from disk, gzipped or plain, going by the gzip magic bytes and not the name. */
export function readLog(file: string): LogRecord[] {
  const bytes = readFileSync(file);
  const gzipped = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  return parseLog((gzipped ? gunzipSync(bytes) : bytes).toString('utf8'));
}

/** Parse `human,bot:shark/gold` into two header players. */
export function parseSlots(slots: string): [HeaderPlayer, HeaderPlayer] {
  const parts = slots.split(',').map((part) => part.trim());
  if (parts.length !== 2) {
    throw new Error('--slots needs exactly two seats, for example "human,bot:shark/gold"');
  }
  const players = parts.map((part, slot): HeaderPlayer => {
    if (part === 'human') {
      return { slot, kind: 'human' };
    }
    if (part.startsWith('bot:')) {
      const bot = createBot(botsData, part.slice(4), 0, slot);
      return { slot, kind: 'bot', bot: bot.id };
    }
    throw new Error(`unknown seat "${part}": use human or bot:<personality>/<tier>`);
  });
  return [players[0], players[1]];
}

interface LiveMatch {
  recorder: Recorder;
  bots: [Bot | null, Bot | null];
  world: World;
}

function makeBots(players: HeaderPlayer[], seed: number): [Bot | null, Bot | null] {
  const bots = players.map((player, slot) =>
    player.kind === 'bot' && player.bot !== undefined
      ? createBot(botsData, player.bot, seed, slot)
      : null,
  );
  return [bots[0], bots[1]];
}

function advance(match: LiveMatch, humanMasks: readonly number[]): GameEvent[] {
  const state = match.recorder.state;
  const masks = [0, 1].map((slot) => {
    const bot = match.bots[slot];
    return bot !== null ? bot.act(viewFor(state, match.world, slot)) : cutMask(humanMasks[slot]);
  });
  return match.recorder.advance(masks);
}

/** Rebuild a session from its log: human masks come from the log, bots play again. */
function rebuild(records: readonly LogRecord[], toTick: number): LiveMatch {
  const header = readHeader(records);
  if (header === null) {
    throw new Error('session log has no valid header');
  }
  const world = buildWorld(tuning, header.table);
  const recorder = new Recorder({
    world,
    seed: header.seed,
    transport: header.transport,
    players: header.players,
  });
  const match: LiveMatch = { recorder, bots: makeBots(header.players, header.seed), world };
  const logged = new Map<number, Array<[number, number]>>();
  for (const record of records) {
    if (record.t === 'input') {
      const list = logged.get(record.tick) ?? [];
      list.push([record.slot, record.b]);
      logged.set(record.tick, list);
    }
  }
  const masks = [0, 0];
  while (recorder.state.tick < toTick && !recorder.over) {
    for (const [slot, mask] of logged.get(recorder.state.tick) ?? []) {
      masks[slot] = mask;
    }
    advance(match, masks);
  }
  return match;
}

function loadSession(dir: string): { match: LiveMatch; cursor: Cursor } {
  if (!existsSync(cursorPath(dir))) {
    throw new Error(`no match in ${dir}: run "match new" first`);
  }
  const cursor = JSON.parse(readFileSync(cursorPath(dir), 'utf8')) as Cursor;
  const match = rebuild(readLog(sessionLogPath(dir)), cursor.tick);
  return { match, cursor };
}

function saveSession(dir: string, match: LiveMatch, masks: [number, number]): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(sessionLogPath(dir), serializeLog(match.recorder.records));
  const cursor: Cursor = { tick: match.recorder.state.tick, masks };
  writeFileSync(cursorPath(dir), JSON.stringify(cursor));
}

export interface MatchNewOptions {
  dir?: string;
  table?: string;
  seed?: number;
  slots?: string;
}

/** `match new`: start a headless match. */
export function matchNew(options: MatchNewOptions = {}): { log: string; observation: string } {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const seed = (options.seed ?? 1) >>> 0;
  const players = parseSlots(options.slots ?? 'human,bot:shark/silver');
  const world = buildWorld(tuning, options.table ?? 'counter');
  const recorder = new Recorder({ world, seed, transport: 'cli', players });
  const match: LiveMatch = { recorder, bots: makeBots(players, seed), world };
  saveSession(dir, match, [0, 0]);
  return { log: sessionLogPath(dir), observation: asciiGod(godView(recorder.state, world)) };
}

/**
 * `match act`: set a seat's mask for the ticks that follow. Give a raw `mask`, or a `level` in
 * millilitres with `lock` to commit it.
 */
export function matchAct(options: {
  dir?: string;
  slot: number;
  mask?: number;
  level?: number;
  lock?: boolean;
}): Cursor {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const { match, cursor } = loadSession(dir);
  if (options.slot !== 0 && options.slot !== 1) {
    throw new Error('--slot must be 0 or 1');
  }
  if (match.bots[options.slot] !== null) {
    throw new Error(`seat ${options.slot} is a bot; only a human seat takes a mask`);
  }
  const fromLevel = makeMask(options.level ?? 0, options.lock === true ? LOCK : 0);
  cursor.masks[options.slot] = options.mask !== undefined ? cutMask(options.mask) : fromLevel;
  writeFileSync(cursorPath(dir), JSON.stringify(cursor));
  return cursor;
}

export interface StepResult {
  tick: number;
  over: boolean;
  events: Array<{ tick: number } & GameEvent>;
}

/** `match step`: advance. `inputsFile` is NDJSON of `{tick, slot, b}` applied to human seats. */
export function matchStep(options: {
  dir?: string;
  ticks: number;
  inputsFile?: string;
}): StepResult {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const { match, cursor } = loadSession(dir);
  if (!Number.isInteger(options.ticks) || options.ticks < 1 || options.ticks > 1_000_000) {
    throw new Error('--ticks must be a whole number from 1 to 1000000');
  }
  const scripted = new Map<number, Array<[number, number]>>();
  if (options.inputsFile !== undefined) {
    const lines = readFileSync(options.inputsFile, 'utf8').split('\n');
    for (const line of lines.filter((text) => text.trim() !== '')) {
      const input = JSON.parse(line) as { tick?: unknown; slot?: unknown; b?: unknown };
      if (
        typeof input.tick !== 'number' ||
        typeof input.slot !== 'number' ||
        typeof input.b !== 'number'
      ) {
        throw new Error('--inputs lines must be {"tick":N,"slot":0|1,"b":MASK}');
      }
      const list = scripted.get(input.tick) ?? [];
      list.push([input.slot, input.b]);
      scripted.set(input.tick, list);
    }
  }
  const masks: [number, number] = [cursor.masks[0], cursor.masks[1]];
  const events: StepResult['events'] = [];
  for (let count = 0; count < options.ticks && !match.recorder.over; count++) {
    const tick = match.recorder.state.tick;
    for (const [slot, mask] of scripted.get(tick) ?? []) {
      if (slot === 0 || slot === 1) {
        masks[slot] = cutMask(mask);
      }
    }
    for (const event of advance(match, masks)) {
      events.push({ tick, ...event });
      if (event.e === 'reveal') {
        // an act lasts one round: a held LOCK must not commit the next cup too
        masks[0] = 0;
        masks[1] = 0;
      }
    }
  }
  saveSession(dir, match, masks);
  return { tick: match.recorder.state.tick, over: match.recorder.over, events };
}

function observeState(state: State, world: World, as: ObserveAs, format: 'json' | 'ascii'): string {
  if (as === 'god') {
    const view = godView(state, world);
    return format === 'json' ? JSON.stringify(view) : asciiGod(view);
  }
  const view = viewFor(state, world, as);
  return format === 'json' ? JSON.stringify(view) : asciiSlot(view);
}

export interface ObserveOptions {
  dir?: string;
  as?: ObserveAs;
  format?: ObserveFormat;
  /** Where a PNG goes. */
  out?: string;
}

/** `match observe`: the state as JSON, ASCII or a frame from the real renderer. */
export async function matchObserve(options: ObserveOptions = {}): Promise<string> {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const { match } = loadSession(dir);
  const as = options.as ?? 'god';
  const format = options.format ?? 'ascii';
  if (format === 'png') {
    const { renderStates } = await import('./render.ts');
    const out = options.out ?? path.join(dir, `observe-t${match.recorder.state.tick}.png`);
    await renderStates([{ state: match.recorder.state, out }], match.world, as);
    return out;
  }
  return observeState(match.recorder.state, match.world, as, format);
}

export interface ReplayInfo {
  log: string;
  table: string;
  seed: number;
  sim: string;
  players: HeaderPlayer[];
  lastTick: number;
  markers: Array<{ tick: number; kind: string; slot?: number; note?: string }>;
  verify: VerifyResult;
}

/** `replay load`: open a recorded match, verify it strictly, and list its markers. */
export function replayLoad(options: {
  dir?: string;
  log: string;
  anyVersion?: boolean;
}): ReplayInfo {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const records = readLog(options.log);
  const header = readHeader(records);
  if (header === null) {
    throw new Error(`${options.log} has no valid header`);
  }
  let lastTick = 0;
  const markers: ReplayInfo['markers'] = [];
  for (const record of records) {
    if (record.t === 'header') {
      continue;
    }
    lastTick = Math.max(lastTick, record.tick);
    if (record.t === 'marker') {
      markers.push({ tick: record.tick, kind: record.kind, slot: record.slot, note: record.note });
    }
  }
  mkdirSync(dir, { recursive: true });
  const cursor: ReplayCursor = { log: path.resolve(options.log), tick: 0 };
  writeFileSync(replayCursorPath(dir), JSON.stringify(cursor));
  return {
    log: cursor.log,
    table: header.table,
    seed: header.seed,
    sim: header.sim,
    players: header.players,
    lastTick,
    markers,
    verify: verify(records, tuning, { anyVersion: options.anyVersion }),
  };
}

function loadReplayCursor(dir: string): ReplayCursor {
  if (!existsSync(replayCursorPath(dir))) {
    throw new Error(`no replay loaded in ${dir}: run "replay load <log>" first`);
  }
  return JSON.parse(readFileSync(replayCursorPath(dir), 'utf8')) as ReplayCursor;
}

/** `replay seek`: move the loaded replay to a tick and observe it there. */
export function replaySeek(options: {
  dir?: string;
  tick: number;
  as?: ObserveAs;
  format?: 'json' | 'ascii';
}): string {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const cursor = loadReplayCursor(dir);
  const records = readLog(cursor.log);
  const header = readHeader(records);
  if (header === null) {
    throw new Error('loaded replay has no valid header');
  }
  const state = stateAt(records, tuning, options.tick);
  cursor.tick = state.tick;
  writeFileSync(replayCursorPath(dir), JSON.stringify(cursor));
  const world = buildWorld(tuning, header.table);
  return observeState(state, world, options.as ?? 'god', options.format ?? 'ascii');
}

/** `replay render`: frames of the loaded replay, drawn by the real renderer. Returns the files. */
export async function replayRender(options: {
  dir?: string;
  from?: number;
  to?: number;
  every?: number;
  outDir?: string;
  as?: ObserveAs;
}): Promise<string[]> {
  const dir = options.dir ?? DEFAULT_SESSION_DIR;
  const cursor = loadReplayCursor(dir);
  const records = readLog(cursor.log);
  const header = readHeader(records);
  if (header === null) {
    throw new Error('loaded replay has no valid header');
  }
  const from = options.from ?? cursor.tick;
  const to = options.to ?? from;
  const every = Math.max(1, options.every ?? 30);
  const outDir = options.outDir ?? path.join(dir, 'frames');
  mkdirSync(outDir, { recursive: true });
  const world = buildWorld(tuning, header.table);
  const jobs: Array<{ state: State; out: string }> = [];
  for (let tick = from; tick <= to; tick += every) {
    const state = stateAt(records, tuning, tick);
    jobs.push({ state, out: path.join(outDir, `t${String(state.tick).padStart(6, '0')}.png`) });
  }
  const { renderStates } = await import('./render.ts');
  await renderStates(jobs, world, options.as ?? 'god');
  return jobs.map((job) => job.out);
}

export interface DiffResult {
  same: boolean;
  tick?: number;
  fields?: Array<{ path: string; a: unknown; b: unknown }>;
}

/** `replay diff`: the first tick where two logs' states differ, and the fields that differ. */
export function replayDiff(options: { logA: string; logB: string }): DiffResult {
  const divergence = firstDivergence(readLog(options.logA), readLog(options.logB), tuning);
  if (divergence === null) {
    return { same: true };
  }
  const fields = diff(divergence.stateA, divergence.stateB).map((change) => ({
    path: change.path.join('.'),
    a: 'oldValue' in change ? change.oldValue : undefined,
    b: 'value' in change ? change.value : undefined,
  }));
  return { same: false, tick: divergence.tick, fields };
}

export interface TournamentResult {
  report: TournamentReport;
  targets: TargetLine[];
}

/** `bots tournament`: bot versus bot at full speed, with the balance targets. */
export function botsTournament(options: {
  roster?: string[];
  games?: number;
  table?: string;
  tier?: string;
  seed?: number;
}): TournamentResult {
  const report = runTournament({
    tuning,
    botsData,
    table: options.table ?? 'counter',
    roster: options.roster ?? balanceRoster(),
    tier: options.tier ?? 'silver',
    games: options.games ?? 10,
    seed: options.seed ?? 1,
  });
  return { report, targets: checkTargets(report, balanceTargets) };
}

function setPath(target: Record<string, unknown>, dotted: string, value: number): void {
  const keys = dotted.split('.');
  let node = target;
  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    if (next === null || typeof next !== 'object') {
      throw new Error(`tuning has no "${dotted}"`);
    }
    node = next as Record<string, unknown>;
  }
  const last = keys[keys.length - 1];
  if (typeof node[last] !== 'number') {
    throw new Error(`tuning "${dotted}" is not a number`);
  }
  node[last] = value;
}

export interface SweepRow {
  value: number;
  missed: string[];
  report: TournamentReport;
}

/** `tune sweep`: one tuning number over a range, on matched seeds, against the balance targets. */
export function tuneSweep(options: {
  param: string;
  values: number[];
  games?: number;
  table?: string;
  tier?: string;
  seed?: number;
}): SweepRow[] {
  return options.values.map((value) => {
    const candidate = structuredClone(tuning);
    setPath(candidate as unknown as Record<string, unknown>, options.param, value);
    const report = runTournament({
      tuning: candidate,
      botsData,
      table: options.table ?? 'counter',
      roster: balanceRoster(),
      tier: options.tier ?? 'silver',
      games: options.games ?? 5,
      seed: options.seed ?? 1,
    });
    const missed = checkTargets(report, balanceTargets)
      .filter((line) => !line.met && line.enoughData)
      .map((line) => `${line.target}=${line.value} (want ${line.want})`);
    return { value, missed, report };
  });
}
