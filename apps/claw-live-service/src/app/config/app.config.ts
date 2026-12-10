import { z } from 'zod';

import { HIGHLIGHT_WORKER_FORBIDDEN_ENV } from '../../common/constants/highlight-worker-access.constants';
import { LiveRole } from '../../common/enums/live-role.enum';
import {
  highlightWorkerDatabaseUrl,
  highlightWorkerDatabaseUrlProblem,
} from '../../common/utilities/highlight-worker-db.utility';
import type { YtdlpRemoteTarget } from '../../modules/sources/types/ytdlp-runner.types';
import { parseEgressUpstream } from '../../modules/sources/utilities/egress-upstream.utility';

const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/** An empty value counts as not set (a compose file often passes `NAME=`). */
function blankAsUnset(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

/**
 * The shared at-rest key (the same ENCRYPTION_KEY other services use). It seals YouTube tokens and
 * the Google OAuth secret with additional authenticated data. Optional: an install without it still
 * boots and Highlight Studio uploads stay off. A value that is set must be 64 hex characters and not
 * all zeros; an empty value counts as not set.
 */
const optionalEncryptionKey = z.preprocess(
  blankAsUnset,
  z
    .string()
    .regex(/^[\da-f]{64}$/iu, 'ENCRYPTION_KEY must be 64 hex characters of random data')
    .refine((key) => !/^0{64}$/u.test(key), 'ENCRYPTION_KEY must not be all zeros')
    .optional(),
);

/**
 * The Highlight worker's own credential. It opens only the live-service worker gateway. The API role
 * may leave it unset: the gateway then refuses every call and no worker database role is created.
 */
const optionalWorkerToken = z.preprocess(
  blankAsUnset,
  z
    .string()
    .min(32, 'HIGHLIGHT_WORKER_TOKEN must be at least 32 characters of random data')
    .regex(/^[\w-]+$/u, 'HIGHLIGHT_WORKER_TOKEN may hold letters, digits, _ and - only')
    .refine((token) => new Set(token).size > 8, 'HIGHLIGHT_WORKER_TOKEN is not random enough')
    .optional(),
);

/**
 * Every variable of the `api` and `all` roles. The Highlight worker has its own, much smaller schema
 * below, because it downloads and decodes hostile media.
 */
const appConfigObjectSchema = z.object({
  NODE_ENV: z.string().default('development'),
  LIVE_SERVICE_PORT: z.coerce.number().int().positive().default(4022),
  LIVE_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  RABBITMQ_URL: z.string().min(1).default('amqp://localhost:5672'),
  AUTH_SERVICE_URL: z.string().url(),
  CHAT_SERVICE_URL: z.string().url(),
  CONNECTOR_SERVICE_URL: z.string().url(),
  FILE_SERVICE_URL: z.string().url(),
  FILE_GENERATION_SERVICE_URL: z.string().url(),
  ROUTING_SERVICE_URL: z.string().url().default('https://routing-service:4004'),
  RESEARCH_SERVICE_URL: z.string().url().default('https://research-service:4016'),
  INTER_SERVICE_AUTH_TOKEN: z.string().min(32),
  /**
   * Required for `api` and `all` (it keys the session close token). The highlight worker never has
   * it: with it, an exploit in a media decoder could mint an access token for any user. Read it
   * through `AppConfig.jwtSecret()`.
   */
  JWT_SECRET: z.preprocess(blankAsUnset, z.string().min(32).optional()),
  HIGHLIGHT_WORKER_TOKEN: optionalWorkerToken,
  /** Where the highlight worker reaches the gateway of the API role. */
  LIVE_SERVICE_URL: z.preprocess(blankAsUnset, z.string().url().optional()),
  LIVE_ALLOW_HTTP_SOURCES: booleanFlag,
  /**
   * The `video-downloader` container: yt-dlp runs there, away from this container's secrets. Both
   * compose files set the pair; unset, yt-dlp runs here. PROXY_HOST is this container's name on the
   * network the two share (where the downloader finds its egress proxy).
   */
  YTDLP_RUNNER_URL: z.preprocess(blankAsUnset, z.string().url().optional()),
  YTDLP_RUNNER_PROXY_HOST: z.preprocess(blankAsUnset, z.string().optional()),
  LIVE_WORKER_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  /** Twitch's public web-player client id (server pull, ADR-221 batch 3); empty turns Twitch pull off. */
  LIVE_TWITCH_CLIENT_ID: z.string().trim().default(''),
  /**
   * Which part runs in this process (see live-role.enum.ts). Defaults to `api`, so a container
   * started without the variable never runs the Highlight engine inside the API process. The dev
   * stack sets `all`; production sets `api` and `highlight-worker` on two containers.
   */
  LIVE_ROLE: z.nativeEnum(LiveRole).default(LiveRole.API),
  ENCRYPTION_KEY: optionalEncryptionKey,
  /**
   * Development only (ADR-259): lets an uploaded video skip the ClamAV scan when the scanner container is not
   * running. It takes effect only with NODE_ENV not `production` AND LIVE_ROLE `all`; production refuses to boot
   * with it set, and the highlight worker's schema does not read it at all.
   */
  HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: booleanFlag,
  CORS_ORIGINS: z.string().optional(),
  CLAW_HOSTNAME: z.string().default('claw.local'),
});

const appConfigSchema = appConfigObjectSchema.superRefine((config, ctx) => {
  if (config.YTDLP_RUNNER_URL !== undefined && config.YTDLP_RUNNER_PROXY_HOST === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['YTDLP_RUNNER_PROXY_HOST'],
      message: 'YTDLP_RUNNER_PROXY_HOST is required when YTDLP_RUNNER_URL is set',
    });
  }
  if (config.JWT_SECRET === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_SECRET'],
      message: 'JWT_SECRET is required unless LIVE_ROLE is highlight-worker',
    });
  }
  if (config.HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP && config.NODE_ENV === 'production') {
    ctx.addIssue({
      code: 'custom',
      path: ['HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP'],
      message:
        'HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP is a development switch and must not be set in production',
    });
  }
  // A worker token equal to a wider secret would hand that secret to the media container.
  const wider = [config.INTER_SERVICE_AUTH_TOKEN, config.JWT_SECRET, config.ENCRYPTION_KEY];
  const token = config.HIGHLIGHT_WORKER_TOKEN;
  if (token !== undefined && wider.includes(token)) {
    ctx.addIssue({
      code: 'custom',
      path: ['HIGHLIGHT_WORKER_TOKEN'],
      message:
        'HIGHLIGHT_WORKER_TOKEN must differ from INTER_SERVICE_AUTH_TOKEN, JWT_SECRET and ENCRYPTION_KEY',
    });
  }
});

/**
 * Everything the `highlight-worker` role reads. No inter-service token, no signing or at-rest key,
 * no Redis, no RabbitMQ, no sibling service: whatever needs one of those goes through the gateway of
 * the API role. A forbidden variable that is set stops the boot (only its name is printed). The
 * database URL names the restricted role and carries no password.
 */
const workerConfigSchema = z
  .looseObject({
    NODE_ENV: z.string().default('development'),
    LIVE_ROLE: z.literal(LiveRole.HIGHLIGHT_WORKER),
    LIVE_DATABASE_URL: z.string().min(1),
    LIVE_SERVICE_URL: z.string().url(),
    /** The egress proxy, the worker's only way to the internet (its networks have no route out). */
    HIGHLIGHT_EGRESS_URL: z
      .string()
      .refine(
        (value) => parseEgressUpstream(value) !== null,
        'HIGHLIGHT_EGRESS_URL must be http://host:port with no path or credentials',
      ),
    HIGHLIGHT_WORKER_TOKEN: optionalWorkerToken,
    LIVE_ALLOW_HTTP_SOURCES: booleanFlag,
    CLAW_HOSTNAME: z.string().default('claw.local'),
  })
  .superRefine((config, ctx) => {
    const values = new Map<string, unknown>(Object.entries(config));
    for (const name of HIGHLIGHT_WORKER_FORBIDDEN_ENV) {
      if (blankAsUnset(values.get(name)) === undefined) continue;
      ctx.addIssue({
        code: 'custom',
        path: [name],
        message: `${name} must not be set when LIVE_ROLE is highlight-worker (the worker decodes untrusted media and must not hold it)`,
      });
    }
    if (config.HIGHLIGHT_WORKER_TOKEN === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['HIGHLIGHT_WORKER_TOKEN'],
        message: 'HIGHLIGHT_WORKER_TOKEN is required for the highlight worker',
      });
    }
    const problem = highlightWorkerDatabaseUrlProblem(config.LIVE_DATABASE_URL);
    if (problem !== null) {
      ctx.addIssue({ code: 'custom', path: ['LIVE_DATABASE_URL'], message: problem });
    }
  });

/** `HIGHLIGHT_EGRESS_URL` exists only in the worker: no other role chains its egress. */
export type AppConfigType = z.infer<typeof appConfigSchema> & { HIGHLIGHT_EGRESS_URL?: string };

/**
 * The worker's configuration in the service's one shape. Whatever it must not have is empty or
 * absent, so a call that tried to use it would fail instead of succeeding.
 */
function workerConfig(parsed: z.output<typeof workerConfigSchema>): AppConfigType {
  const token = parsed.HIGHLIGHT_WORKER_TOKEN ?? '';
  return {
    NODE_ENV: parsed.NODE_ENV,
    LIVE_ROLE: parsed.LIVE_ROLE,
    LIVE_DATABASE_URL: highlightWorkerDatabaseUrl(parsed.LIVE_DATABASE_URL, token),
    LIVE_SERVICE_URL: parsed.LIVE_SERVICE_URL,
    HIGHLIGHT_EGRESS_URL: parsed.HIGHLIGHT_EGRESS_URL,
    HIGHLIGHT_WORKER_TOKEN: token,
    LIVE_ALLOW_HTTP_SOURCES: parsed.LIVE_ALLOW_HTTP_SOURCES,
    CLAW_HOSTNAME: parsed.CLAW_HOSTNAME,
    LIVE_SERVICE_PORT: 4022,
    LIVE_WORKER_MAX_CONCURRENCY: 1,
    LIVE_TWITCH_CLIENT_ID: '',
    REDIS_URL: '',
    RABBITMQ_URL: '',
    AUTH_SERVICE_URL: '',
    CHAT_SERVICE_URL: '',
    CONNECTOR_SERVICE_URL: '',
    FILE_SERVICE_URL: '',
    FILE_GENERATION_SERVICE_URL: '',
    ROUTING_SERVICE_URL: '',
    RESEARCH_SERVICE_URL: '',
    INTER_SERVICE_AUTH_TOKEN: '',
    JWT_SECRET: undefined,
    ENCRYPTION_KEY: undefined,
    // The worker is isolated itself: its yt-dlp runs in its own container.
    YTDLP_RUNNER_URL: undefined,
    YTDLP_RUNNER_PROXY_HOST: undefined,
    // The worker never reads the development switch: it always scans.
    HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
    CORS_ORIGINS: undefined,
  };
}

let cachedConfig: AppConfigType | undefined;

export class AppConfig {
  static validate(): AppConfigType {
    cachedConfig =
      process.env['LIVE_ROLE'] === LiveRole.HIGHLIGHT_WORKER
        ? workerConfig(AppConfig.checked(workerConfigSchema.safeParse(process.env)))
        : AppConfig.checked(appConfigSchema.safeParse(process.env));
    return cachedConfig;
  }

  static get(): AppConfigType {
    return cachedConfig ?? AppConfig.validate();
  }

  /**
   * The video downloader, or undefined (yt-dlp then runs here). Read on its own, so a module that
   * runs yt-dlp can be built without the whole environment; the schema above judges the values at boot.
   */
  static ytdlpRemote(): YtdlpRemoteTarget | undefined {
    const url = process.env['YTDLP_RUNNER_URL']?.trim() ?? '';
    const proxyHost = process.env['YTDLP_RUNNER_PROXY_HOST']?.trim() ?? '';
    return url === '' || proxyHost === '' ? undefined : { url, proxyHost };
  }

  /** The close-token key. Throws in a role that has none (only `highlight-worker`, which never signs one). */
  static jwtSecret(): string {
    const configured = AppConfig.get().JWT_SECRET;
    if (typeof configured !== 'string') throw new Error('JWT_SECRET is not set in this LIVE_ROLE');
    return configured;
  }

  /** Names and messages only: a value never reaches the error. */
  private static checked<TValue>(result: z.ZodSafeParseResult<TValue>): TValue {
    if (!result.success) {
      const formatted = result.error.issues
        .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
        .join('\n');
      throw new Error(`Invalid environment configuration:\n${formatted}`);
    }
    return result.data;
  }
}
