import { z } from 'zod';

import {
  CREDIT_JOB_REFUND_KINDS,
  CREDIT_JOB_REFUND_MAX_REQUEST_IDS,
} from '../constants/credit-job-refund.constants';
import {
  CREDIT_REQUEST_ID_MAX_LENGTH,
  CREDIT_USER_ID_MAX_LENGTH,
} from '../constants/credit.constants';

export const creditJobRefundSchema = z.strictObject({
  userId: z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH),
  /** No hold named is older: it keeps the read on the (user, time) index. */
  since: z.iso.datetime(),
  requestIds: z
    .array(z.string().min(1).max(CREDIT_REQUEST_ID_MAX_LENGTH))
    .min(1)
    .max(CREDIT_JOB_REFUND_MAX_REQUEST_IDS),
  /** What the job gave back for, so the ledger row says it right. Absent: no clips, as before. */
  reason: z.enum(CREDIT_JOB_REFUND_KINDS).optional(),
});

export type CreditJobRefundDto = z.infer<typeof creditJobRefundSchema>;
