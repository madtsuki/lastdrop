// The schema every frame from a client is checked against before anything reads it. Server only.
import { VALID_BITS } from '../sim/bits.ts';
import { z } from 'zod';
import { PID_PATTERN, ROOM_CODE_LENGTH, type ClientMessage } from './protocol.ts';

/** The most mask changes one pour may carry; the authority bounds it again against its window. */
const MAX_CHANGES = 2000;
/** Well past the longest token a challenge provider issues; the kit holds the same bound. */
const MAX_CHALLENGE_TOKEN_LENGTH = 8192;

const pid = z.string().regex(PID_PATTERN);
const version = z.string().min(1).max(64);

export const clientMessageSchema = z.discriminatedUnion('t', [
  z.strictObject({
    t: z.literal('create'),
    table: z.string().min(1).max(32),
    pid,
    sim: version,
    tuning: version,
    // the token of the check that a person is asking, when the server has one set
    challenge: z.string().min(1).max(MAX_CHALLENGE_TOKEN_LENGTH).optional(),
  }),
  z.strictObject({
    t: z.literal('join'),
    code: z.string().length(ROOM_CODE_LENGTH),
    pid,
    sim: version,
    tuning: version,
  }),
  z.strictObject({
    t: z.literal('pour'),
    // the round these masks are for: a pour that arrives for a round already played is refused
    round: z.int().min(1).max(1000),
    changes: z
      .array(
        z.strictObject({ tick: z.int().min(0).max(10_000_000), b: z.int().min(0).max(VALID_BITS) }),
      )
      .max(MAX_CHANGES),
  }),
  z.strictObject({ t: z.literal('report'), note: z.string().max(280).optional() }),
  z.strictObject({ t: z.literal('rematch') }),
]);

/** Parse one frame. Null when it is not JSON or does not match the schema. */
export function parseClientMessage(text: string): ClientMessage | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const result = clientMessageSchema.safeParse(raw);
  return result.success ? result.data : null;
}
