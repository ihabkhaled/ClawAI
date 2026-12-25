import { z } from 'zod';

/** The two fields of auth's `PaygWalletSnapshot` the refund cap reads, in micro-USD. */
export const creditWalletSchema = z.object({
  purchasedMicroUsd: z.number().int().nonnegative(),
  availableMicroUsd: z.number().int().nonnegative(),
});

/** The field of a `billing.credit.topup_reversed` outbox payload the cap counts. */
export const reversalEventSchema = z.object({ creditMicroUsd: z.string().regex(/^\d+$/u) });
