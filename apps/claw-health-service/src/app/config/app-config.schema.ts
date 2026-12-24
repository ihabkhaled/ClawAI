import { z } from 'zod';

/**
 * The same variables auth-service reads for transactional mail, plus the shared
 * Redis URL. Every field falls back instead of failing: a bad value switches a
 * channel off and never stops the service from booting.
 */
export const alertEnvSchema = z.object({
  REDIS_URL: z.string().max(2048).optional().catch(undefined),
  PUBLIC_SITE_URL: z.string().max(2048).optional().catch(undefined),
  CONTACT_EMAIL_ENABLED: z.string().max(16).optional().catch(undefined),
  CONTACT_EMAIL_PROVIDER: z.string().max(16).optional().catch(undefined),
  CONTACT_EMAIL_FROM: z
    .string()
    .max(320)
    .default('no-reply@claw-ai.co')
    .catch('no-reply@claw-ai.co'),
  CONTACT_EMAIL_TO: z.string().max(320).optional().catch(undefined),
  CONTACT_SMTP_HOST: z.string().max(255).optional().catch(undefined),
  CONTACT_SMTP_PORT: z.coerce.number().int().positive().max(65_535).default(587).catch(587),
  CONTACT_SMTP_USER: z.string().max(320).optional().catch(undefined),
  CONTACT_SMTP_PASS: z.string().max(1024).optional().catch(undefined),
  /** Whether this host runs incident-service (compose profile `incident`). Anything but true, 1 or yes means it does not. */
  CLAW_INCIDENT_SERVICE: z.string().max(16).optional().catch(undefined),
});
