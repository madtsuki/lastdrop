// The MCP server: the same verbs as the CLI, as tools, calling the same functions in
// tools/session.ts. Built on the protocol's official SDK. Run: npm run mcp
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import packageJson from '../package.json' with { type: 'json' };
import {
  DEFAULT_SESSION_DIR,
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
} from './session.ts';

const viewer = z.enum(['god', '0', '1']).optional().describe('whose eyes: god, or seat 0 or 1');

function asViewer(value: 'god' | '0' | '1' | undefined): 'god' | 0 | 1 {
  if (value === '0') {
    return 0;
  }
  return value === '1' ? 1 : 'god';
}

function text(value: unknown): { content: Array<{ type: 'text'; text: string }> } {
  const body = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: 'text', text: body }] };
}

/** An MCP server whose session files live in `dir`. */
export function createMcpServer(dir: string = DEFAULT_SESSION_DIR): McpServer {
  const server = new McpServer({ name: 'lastdrop', version: packageJson.version });

  server.registerTool(
    'match_new',
    {
      description: 'Start a headless match. Seats: "human" or "bot:<personality>/<tier>".',
      inputSchema: {
        table: z.string().optional(),
        seed: z.number().int().optional(),
        slots: z.string().optional().describe('for example "human,bot:shark/gold"'),
      },
    },
    (input) => text(matchNew({ dir, ...input })),
  );
  server.registerTool(
    'match_step',
    {
      description: 'Advance the match by a number of ticks (60 per second). Returns the events.',
      inputSchema: { ticks: z.number().int().min(1), inputsFile: z.string().optional() },
    },
    (input) => text(matchStep({ dir, ...input })),
  );
  server.registerTool(
    'match_observe',
    {
      description: 'Observe the match: ASCII by default, JSON, or a PNG from the real renderer.',
      inputSchema: {
        as: viewer,
        format: z.enum(['ascii', 'json', 'png']).optional(),
        out: z.string().optional().describe('file for a PNG'),
      },
    },
    async (input) =>
      text(
        await matchObserve({ dir, as: asViewer(input.as), format: input.format, out: input.out }),
      ),
  );
  server.registerTool(
    'match_act',
    {
      description:
        "Hold a human seat's cup at a level in millilitres for the next ticks; lock commits it. Or give a raw mask (LOCK=1, REPORT=2, level<<2).",
      inputSchema: {
        slot: z.number().int().min(0).max(1),
        level: z.number().int().min(0).max(1023).optional(),
        lock: z.boolean().optional(),
        mask: z.number().int().min(0).optional(),
      },
    },
    (input) => text(matchAct({ dir, ...input })),
  );
  server.registerTool(
    'replay_load',
    {
      description: 'Open a recorded match log, verify it strictly and list its markers.',
      inputSchema: { log: z.string(), anyVersion: z.boolean().optional() },
    },
    (input) => text(replayLoad({ dir, ...input })),
  );
  server.registerTool(
    'replay_seek',
    {
      description: 'Move the loaded replay to a tick and observe it there.',
      inputSchema: {
        tick: z.number().int().min(0),
        as: viewer,
        format: z.enum(['ascii', 'json']).optional(),
      },
    },
    (input) =>
      text(replaySeek({ dir, tick: input.tick, as: asViewer(input.as), format: input.format })),
  );
  server.registerTool(
    'replay_render',
    {
      description: 'Render frames of the loaded replay with the real renderer. Returns PNG paths.',
      inputSchema: {
        from: z.number().int().min(0).optional(),
        to: z.number().int().min(0).optional(),
        every: z.number().int().min(1).optional(),
        outDir: z.string().optional(),
        as: viewer,
      },
    },
    async (input) => text(await replayRender({ dir, ...input, as: asViewer(input.as) })),
  );
  server.registerTool(
    'replay_diff',
    {
      description: 'The first tick where two logs diverge, with the fields that differ.',
      inputSchema: { logA: z.string(), logB: z.string() },
    },
    (input) => text(replayDiff(input)),
  );
  server.registerTool(
    'bots_tournament',
    {
      description: 'Bot versus bot at full speed. Returns statistics and the balance targets.',
      inputSchema: {
        roster: z.array(z.string()).optional(),
        games: z.number().int().min(1).max(500).optional(),
        table: z.string().optional(),
        tier: z.string().optional(),
        seed: z.number().int().optional(),
      },
    },
    (input) => text(botsTournament(input)),
  );
  server.registerTool(
    'tune_sweep',
    {
      description: 'Sweep one tuning number over values on matched seeds; lists missed targets.',
      inputSchema: {
        param: z
          .string()
          .describe('dotted path in data/tuning.json, for example tables.counter.flaskUnits'),
        values: z.array(z.number()).min(1).max(12),
        games: z.number().int().min(1).max(100).optional(),
        table: z.string().optional(),
        tier: z.string().optional(),
        seed: z.number().int().optional(),
      },
    },
    (input) =>
      text(
        tuneSweep(input).map((row) => ({
          value: row.value,
          missed: row.missed,
          best: row.report.bots[0],
        })),
      ),
  );
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void createMcpServer().connect(new StdioServerTransport());
}
