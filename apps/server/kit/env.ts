// Settings every madtsuki game server reads from the environment, the same names in every game.
// Nothing here knows which game it is: the game passes its name, version and default port.
// Every setting is a zod schema: one place says what is allowed, and a bad value stops the start.
import { z } from 'zod';

/** A variable set to nothing (`NAME=` in an env file) is the same as one not set. */
const emptyIsUnset = (value: unknown): unknown => (value === '' ? undefined : value);

/**
 * A count, a size or a time: a finite number above zero. Anything else stops the server at start
 * with the setting's name, so a typo can never switch a limit off or set it to nothing.
 */
export const positive = (fallback: number) =>
  z.preprocess(emptyIsUnset, z.coerce.number().positive().finite().default(fallback));

/** On for `1` or `true`, off for `0` or `false`. Any other spelling is refused, not guessed at. */
export const flag = z.preprocess(
  emptyIsUnset,
  z
    .enum(['1', 'true', '0', 'false'])
    .default('false')
    .transform((value) => value === '1' || value === 'true'),
);

/** Text with a default. */
export const text = (fallback: string) => z.preprocess(emptyIsUnset, z.string().default(fallback));

/**
 * Read settings from the environment through a schema. On a bad value this throws one sentence per
 * setting, naming it: the server refuses to start instead of running on a guess.
 */
export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  env: NodeJS.ProcessEnv,
): z.output<Schema> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`,
    );
    throw new Error(`bad settings\n  ${problems.join('\n  ')}`);
  }
  return parsed.data;
}

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface TelemetryConfig {
  /** OpenTelemetry is off unless `OTEL_ENABLED` is on. Off costs nothing. */
  enabled: boolean;
  /** OTLP over HTTP, without the `/v1/...` part. */
  endpoint: string;
  headers: Record<string, string>;
  /** Fraction of traces kept, 0 to 1. */
  sampleRate: number;
  metricIntervalMs: number;
}

export interface KitConfig {
  /** The game's slug: the service name in logs, traces and metrics. */
  service: string;
  version: string;
  commit: string;
  port: number;
  logLevel: LogLevel;
  /** `json` for machines (the default), `pretty` for a person at a terminal. */
  logFormat: 'json' | 'pretty';
  /**
   * Trust X-Forwarded-For. Only behind exactly one proxy that appends to it: the last entry is the
   * one that proxy wrote, and everything before it is the client's word.
   */
  trustProxy: boolean;
  /** How long a stop waits for matches in play before it ends them. */
  shutdownGraceMs: number;
  /** Bearer token for `/debug/*`. Empty means those routes do not exist. */
  adminToken: string;
  telemetry: TelemetryConfig;
}

export interface KitDefaults {
  service: string;
  version: string;
  commit: string;
  port: number;
}

/** `key=value,key2=value2`, values percent-decoded: the OTEL_EXPORTER_OTLP_HEADERS format. */
const headerList = z.preprocess(
  emptyIsUnset,
  z
    .string()
    .default('')
    .transform((raw, context) => {
      const headers: Record<string, string> = {};
      for (const part of raw.split(',').filter((entry) => entry.trim() !== '')) {
        const at = part.indexOf('=');
        if (at <= 0) {
          context.addIssue({ code: 'custom', message: 'expected key=value pairs split by commas' });
          return z.NEVER;
        }
        try {
          headers[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
        } catch {
          context.addIssue({ code: 'custom', message: 'a value is not valid percent-encoding' });
          return z.NEVER;
        }
      }
      return headers;
    }),
);

/** The settings every madtsuki game server reads, by the names an operator sets. */
export function kitEnvSchema(defaults: KitDefaults) {
  return z.object({
    PORT: positive(defaults.port),
    // a test run stays quiet unless it asks for logs
    LOG_LEVEL: z.preprocess(
      emptyIsUnset,
      z.enum(LOG_LEVELS).default(process.env.NODE_TEST_CONTEXT === undefined ? 'info' : 'silent'),
    ),
    LOG_FORMAT: z.preprocess(emptyIsUnset, z.enum(['json', 'pretty']).default('json')),
    TRUST_PROXY: flag,
    SHUTDOWN_GRACE_SECONDS: positive(20),
    ADMIN_TOKEN: text(''),
    OTEL_ENABLED: flag,
    OTEL_SERVICE_NAME: text(defaults.service),
    // pasted with a signal path (…/v1/traces), it is still the base
    OTEL_EXPORTER_OTLP_ENDPOINT: z.preprocess(
      emptyIsUnset,
      z
        .url()
        .default('http://localhost:4318')
        .transform((url) => url.replace(/\/$/, '').replace(/\/v1\/(traces|metrics|logs)$/i, '')),
    ),
    OTEL_EXPORTER_OTLP_HEADERS: headerList,
    OTEL_TRACES_SAMPLE_RATE: z.preprocess(emptyIsUnset, z.coerce.number().min(0).max(1).default(1)),
    OTEL_METRIC_EXPORT_INTERVAL: positive(30_000),
  });
}

export function loadKitConfig(env: NodeJS.ProcessEnv, defaults: KitDefaults): KitConfig {
  const parsed = parseEnv(kitEnvSchema(defaults), env);
  return {
    service: parsed.OTEL_SERVICE_NAME,
    version: defaults.version,
    commit: defaults.commit,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    logFormat: parsed.LOG_FORMAT,
    trustProxy: parsed.TRUST_PROXY,
    shutdownGraceMs: parsed.SHUTDOWN_GRACE_SECONDS * 1000,
    adminToken: parsed.ADMIN_TOKEN,
    telemetry: {
      enabled: parsed.OTEL_ENABLED,
      endpoint: parsed.OTEL_EXPORTER_OTLP_ENDPOINT,
      headers: parsed.OTEL_EXPORTER_OTLP_HEADERS,
      sampleRate: parsed.OTEL_TRACES_SAMPLE_RATE,
      metricIntervalMs: parsed.OTEL_METRIC_EXPORT_INTERVAL,
    },
  };
}
