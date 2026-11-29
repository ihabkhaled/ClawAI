import { z } from 'zod';

export const safetyConsentsSchema = z
  .array(
    z.object({
      kind: z.enum(['SECRET', 'EMAIL', 'CARD', 'ACCOUNT', 'SSN', 'IBAN']),
      hash: z.string().length(64),
      consentedAt: z.string(),
    }),
  )
  .catch([]);
