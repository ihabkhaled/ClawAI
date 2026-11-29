import { z } from 'zod';

const common = {
  idempotencyKey: z.string().min(1).max(200),
  correlationId: z.string().min(1).max(200),
  /** Spent only when the draft needs a fresh review. */
  capMicroUsd: z.number().int().safe().positive(),
};

export const resolvePublicationSafetySchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('REDACT') }).strict(),
  z
    .object({
      ...common,
      action: z.literal('CONSENT'),
      /** The author's explicit "these are public and I have the right to publish them". */
      acknowledged: z.literal(true),
    })
    .strict(),
]);

export type ResolvePublicationSafetyDto = z.infer<typeof resolvePublicationSafetySchema>;
