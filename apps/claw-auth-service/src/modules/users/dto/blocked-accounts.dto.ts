import { z } from 'zod';

/** The most ids one standing question may carry; agent-service batches to this. */
export const BLOCKED_ACCOUNTS_MAX_IDS = 200;

export const blockedAccountsBodySchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(BLOCKED_ACCOUNTS_MAX_IDS),
  })
  .strict();
export type BlockedAccountsBodyDto = z.infer<typeof blockedAccountsBodySchema>;
