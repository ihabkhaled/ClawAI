import { z } from 'zod';

/** auth-service's answer to `internal/quota/features/reserve`, validated before it is believed. */
export const featureReservationSchema = z.discriminatedUnion('allowed', [
  z.object({ allowed: z.literal(true), reservationId: z.string().min(1).max(64).nullable() }),
  z.object({
    allowed: z.literal(false),
    reason: z.string().min(1).max(64),
    used: z.number().int().min(0),
    limit: z.number().int().min(0),
    window: z.string().max(32).nullable(),
  }),
]);
