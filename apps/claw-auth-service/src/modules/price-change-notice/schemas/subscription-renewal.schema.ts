import { z } from 'zod';

import { BillingIntervalKind } from '../../../generated/prisma';

/** What this module reads from payment-service's subscription status. */
export const subscriptionRenewalSchema = z.object({
  subscriptionId: z.string().min(1),
  userId: z.string().min(1),
  status: z.string().min(1),
  cancelAtPeriodEnd: z.boolean(),
  gatewayRenews: z.boolean(),
  billingInterval: z.enum(BillingIntervalKind),
  currentPeriodEnd: z.iso.datetime(),
});
