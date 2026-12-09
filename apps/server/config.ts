// Server settings from the environment. A numeric setting that is not finite and positive falls
// back to its default, so a typo cannot switch a limit off.

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface ServerConfig {
  port: number;
  /** Folder of the built client to serve, or '' to serve none. */
  staticDir: string;
  logDir: string;
  logRetentionDays: number;
  maxRooms: number;
  maxConnections: number;
  /** Time allowed beyond the pour window for the reveal, the countdown and the network. */
  roundExtraMs: number;
  /** How long a round waits for a seat whose connection is gone. */
  leaverGraceMs: number;
  /** How long a room with nobody connected is kept for a resume. */
  emptyRoomMs: number;
  heartbeatMs: number;
  /** Trust X-Forwarded-For for rate limiting. Only behind a proxy that sets it. */
  trustProxy: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    port: positive(env.PORT, 3210),
    staticDir: env.STATIC_DIR ?? 'dist',
    logDir: env.LOG_DIR ?? 'logs',
    logRetentionDays: positive(env.LOG_RETENTION_DAYS, 30),
    maxRooms: positive(env.MAX_ROOMS, 200),
    maxConnections: positive(env.MAX_CONNECTIONS, 500),
    roundExtraMs: positive(env.ROUND_EXTRA_MS, 15_000),
    leaverGraceMs: positive(env.LEAVER_GRACE_MS, 4_000),
    emptyRoomMs: positive(env.EMPTY_ROOM_MS, 60_000),
    heartbeatMs: positive(env.HEARTBEAT_MS, 15_000),
    trustProxy: env.TRUST_PROXY === '1',
  };
}
