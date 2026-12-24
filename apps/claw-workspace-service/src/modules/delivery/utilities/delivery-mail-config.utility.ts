import type { SmtpConfig } from '@claw/shared-utilities/email';
import { z } from 'zod';

const mailSchema = z.object({
  CONTACT_EMAIL_ENABLED: z.literal('true'),
  CONTACT_EMAIL_PROVIDER: z.literal('smtp'),
  CONTACT_EMAIL_FROM: z.string().min(3),
  CONTACT_SMTP_HOST: z.string().min(1),
  CONTACT_SMTP_PORT: z.coerce.number().int().positive().default(587),
  CONTACT_SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  CONTACT_SMTP_USER: z.string().min(1),
  CONTACT_SMTP_PASS: z.string().min(1),
});

/** The platform's existing SMTP variables (auth and payment use them). Null = email is off. */
export function readDeliveryMailConfig(
  env: Record<string, string | undefined>,
): { smtp: SmtpConfig; from: string } | null {
  const parsed = mailSchema.safeParse(env);
  if (!parsed.success) return null;
  const value = parsed.data;
  return {
    from: value.CONTACT_EMAIL_FROM,
    smtp: {
      host: value.CONTACT_SMTP_HOST,
      port: value.CONTACT_SMTP_PORT,
      secure: value.CONTACT_SMTP_SECURE === 'true',
      user: value.CONTACT_SMTP_USER,
      pass: value.CONTACT_SMTP_PASS,
    },
  };
}
