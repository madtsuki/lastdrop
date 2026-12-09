// The agent CLI. Every verb is a function in tools/session.ts; this file only parses arguments.
// Usage: npm run cli -- <group> <verb> [options]     (npm run cli -- help)
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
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
  type ObserveAs,
  type ObserveFormat,
} from './session.ts';

const HELP = `lastdrop agent CLI

  match new      [--table counter|shot|cellar] [--seed N] [--slots "human,bot:shark/gold"]
  match step     --ticks N [--inputs file.ndjson]
  match observe  [--as god|0|1] [--format ascii|json|png] [--out file.png]
  match act      --slot 0|1 --level ML [--lock]     hold the cup at ML millilitres; --lock commits
  match act      --slot 0|1 --mask N                raw mask: LOCK=1 REPORT=2 level<<2
  replay load    <log> [--any-version]
  replay seek    <tick> [--as god|0|1] [--format ascii|json]
  replay render  [--from T] [--to T] [--every N] [--out dir] [--as god|0|1]
  replay diff    <logA> <logB>
  bots tournament [--roster a,b,c] [--games N] [--table T] [--tier bronze|silver|gold] [--seed N]
  tune sweep     --param pourWindowTicks --range 480,720,960 [--games N] [--table T]

Every command takes --dir <folder> (default .lastdrop) for its session files.`;

function parseAs(value: string | undefined): ObserveAs {
  if (value === undefined || value === 'god') {
    return 'god';
  }
  if (value === '0' || value === '1') {
    return value === '0' ? 0 : 1;
  }
  throw new Error('--as must be god, 0 or 1');
}

function number(value: string | undefined, name: string): number {
  const parsed = Number(value);
  if (value === undefined || !Number.isFinite(parsed)) {
    throw new Error(`${name} needs a number`);
  }
  return parsed;
}

function optionalNumber(value: string | undefined, name: string): number | undefined {
  return value === undefined ? undefined : number(value, name);
}

/** Run one CLI command and return what it prints. */
export async function runCli(argv: string[]): Promise<string> {
  if (argv.includes('--help') || argv.includes('-h')) {
    return HELP;
  }
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      table: { type: 'string' },
      seed: { type: 'string' },
      slots: { type: 'string' },
      ticks: { type: 'string' },
      inputs: { type: 'string' },
      as: { type: 'string' },
      format: { type: 'string' },
      out: { type: 'string' },
      slot: { type: 'string' },
      mask: { type: 'string' },
      level: { type: 'string' },
      lock: { type: 'boolean' },
      from: { type: 'string' },
      to: { type: 'string' },
      every: { type: 'string' },
      roster: { type: 'string' },
      games: { type: 'string' },
      tier: { type: 'string' },
      param: { type: 'string' },
      range: { type: 'string' },
      'any-version': { type: 'boolean' },
    },
  });
  const [group, verb, ...rest] = positionals;
  const dir = values.dir;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  switch (`${group ?? ''} ${verb ?? ''}`.trim()) {
    case 'match new':
      return json(
        matchNew({
          dir,
          table: values.table,
          seed: optionalNumber(values.seed, '--seed'),
          slots: values.slots,
        }),
      );
    case 'match step':
      return json(
        matchStep({ dir, ticks: number(values.ticks, '--ticks'), inputsFile: values.inputs }),
      );
    case 'match observe':
      return matchObserve({
        dir,
        as: parseAs(values.as),
        format: (values.format ?? 'ascii') as ObserveFormat,
        out: values.out,
      });
    case 'match act':
      return json(
        matchAct({
          dir,
          slot: number(values.slot, '--slot'),
          mask: optionalNumber(values.mask, '--mask'),
          level: optionalNumber(values.level, '--level'),
          lock: values.lock,
        }),
      );
    case 'replay load':
      return json(replayLoad({ dir, log: rest[0] ?? '', anyVersion: values['any-version'] }));
    case 'replay seek':
      return replaySeek({
        dir,
        tick: number(rest[0], 'replay seek <tick>'),
        as: parseAs(values.as),
        format: values.format === 'json' ? 'json' : 'ascii',
      });
    case 'replay render':
      return json(
        await replayRender({
          dir,
          from: optionalNumber(values.from, '--from'),
          to: optionalNumber(values.to, '--to'),
          every: optionalNumber(values.every, '--every'),
          outDir: values.out,
          as: parseAs(values.as),
        }),
      );
    case 'replay diff':
      return json(replayDiff({ logA: rest[0] ?? '', logB: rest[1] ?? '' }));
    case 'bots tournament':
      return json(
        botsTournament({
          roster: values.roster?.split(','),
          games: optionalNumber(values.games, '--games'),
          table: values.table,
          tier: values.tier,
          seed: optionalNumber(values.seed, '--seed'),
        }),
      );
    case 'tune sweep':
      return json(
        tuneSweep({
          param: values.param ?? '',
          values: (values.range ?? '').split(',').map((value) => number(value, '--range')),
          games: optionalNumber(values.games, '--games'),
          table: values.table,
          tier: values.tier,
          seed: optionalNumber(values.seed, '--seed'),
        }).map((row) => ({ value: row.value, missed: row.missed, best: row.report.bots[0] })),
      );
    case 'help':
    case '':
      return HELP;
    default:
      throw new Error(`unknown verb "${[group, verb].join(' ').trim()}"\n${HELP}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runCli(process.argv.slice(2)).then(
    (output) => console.log(output),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
