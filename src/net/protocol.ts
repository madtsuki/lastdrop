// The messages between a client and the room server. Types only: the validation schema lives in
// protocol-schema.ts and is imported by the server alone, so the schema library stays out of the
// client's download.
import type { SlotView, ViewEvent } from '../sim/observe.ts';
import type { InputChange } from './authority.ts';

/** The WebSocket path on the server. */
export const SOCKET_PATH = '/ws';

export type ClientMessage =
  | { t: 'create'; table: string; pid: string; sim: string; tuning: string; challenge?: string }
  | { t: 'join'; code: string; pid: string; sim: string; tuning: string }
  | { t: 'pour'; round: number; changes: InputChange[] }
  | { t: 'report'; note?: string }
  | { t: 'rematch' };

/** Why the server refused something. The client turns a code into words. */
export type ServerErrorCode =
  'no_room' | 'room_full' | 'version' | 'rate' | 'busy' | 'challenge' | 'bad_message';

export type ServerMessage =
  | { t: 'room'; code: string; slot: number; table: string }
  | { t: 'open'; fresh: boolean; events: ViewEvent[]; view: SlotView; deadlineMs: number }
  | { t: 'end'; events: ViewEvent[]; view: SlotView; log: string }
  | { t: 'peer'; state: 'left' | 'back' | 'rematch' }
  | { t: 'error'; code: ServerErrorCode };

/** Room codes: four letters from an alphabet with no look-alikes. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;

/** A pseudonymous player id: random, made on the device, never a name. */
export const PID_PATTERN = /^p_[0-9a-f]{8,32}$/;
