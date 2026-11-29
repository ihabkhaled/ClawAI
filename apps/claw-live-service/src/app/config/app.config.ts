import { z } from 'zod';

import { LiveRole } from '../../common/enums/live-role.enum';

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
 * Every variable of the service. The rules that depend on `LIVE_ROLE` (the secrets the Highlight
 * worker must never hold, because it downloads and decodes hostile media) are in the refinement
 * below.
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
   * Required for `api` and `all` (it keys the session close token). Optional for
   * `highlight-worker`, which never uses it: with it, an exploit in a media decoder could mint an
   * access token for any user. Read it through `AppConfig.jwtSecret()`.
   */
  JWT_SECRET: z.preprocess(blankAsUnset, z.string().min(32).optional()),
  LIVE_ALLOW_HTTP_SOURCES: booleanFlag,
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
  CORS_ORIGINS: z.string().optional(),
  CLAW_HOSTNAME: z.string().default('claw.local'),
});

const appConfigSchema = appConfigObjectSchema.superRefine((config, ctx) => {
  if (config.LIVE_ROLE === LiveRole.HIGHLIGHT_WORKER) {
    if (config.ENCRYPTION_KEY !== undefined) {
      // The name only, never the value.
      ctx.addIssue({
        code: 'custom',
        path: ['ENCRYPTION_KEY'],
        message:
          'ENCRYPTION_KEY must not be set when LIVE_ROLE is highlight-worker (the worker decodes untrusted media and must not hold the key)',
      });
    }
    return;
  }
  if (config.JWT_SECRET === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_SECRET'],
      message: 'JWT_SECRET is required unless LIVE_ROLE is highlight-worker',
    });
  }
});

export type AppConfigType = z.infer<typeof appConfigSchema>;

let cachedConfig: AppConfigType | undefined;

export class AppConfig {
  static validate(): AppConfigType {
    const result = appConfigSchema.safeParse(process.env);
    if (!result.success) {
      const formatted = result.error.issues
        .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
        .join('\n');
      throw new Error(`Invalid environment configuration:\n${formatted}`);
    }
    cachedConfig = result.data;
    return cachedConfig;
  }

  static get(): AppConfigType {
    return cachedConfig ?? AppConfig.validate();
  }

  /** The close-token key. Throws in a role that has none (only `highlight-worker`, which never signs one). */
  static jwtSecret(): string {
    const configured = AppConfig.get().JWT_SECRET;
    if (typeof configured !== 'string') throw new Error('JWT_SECRET is not set in this LIVE_ROLE');
    return configured;
  }
}
