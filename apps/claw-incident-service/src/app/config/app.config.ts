import { INCIDENT_SERVICE_PORT } from '@claw/shared-constants';
import { z } from 'zod';

/** Secrets and bootstrap only. Every limit is a registry setting and every switch a row of `incident_config`. */
const appConfigSchema = z.object({
  NODE_ENV: z.string().default('development'),
  INCIDENT_SERVICE_PORT: z.coerce.number().int().positive().default(INCIDENT_SERVICE_PORT),
  INCIDENT_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  AUTH_SERVICE_URL: z.string().url(),
  INTER_SERVICE_AUTH_TOKEN: z.string().min(32),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGINS: z.string().optional(),
  // The fix runner's own secret. Unset or empty: both runner routes refuse everyone (the default).
  INCIDENT_HEAL_TOKEN: z
    .union([z.literal(''), z.string().min(32)])
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  CLAW_HOSTNAME: z.string().default('claw.local'),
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
}
