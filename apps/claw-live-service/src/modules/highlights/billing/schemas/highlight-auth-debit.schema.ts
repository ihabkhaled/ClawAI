import { z } from 'zod';

/** auth-service `POST /internal/credit/job-debits`. A total it cannot state safely is refused. */
export const highlightAuthDebitReplySchema = z.object({
  items: z.array(
    z.object({
      key: z.string().min(1).max(64),
      debitedMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    }),
  ),
});
