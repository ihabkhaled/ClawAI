import { z } from 'zod';

import {
  CREDIT_DEBIT_LOOKUP_KEY_MAX_LENGTH,
  CREDIT_DEBIT_LOOKUP_MAX_GROUPS,
  CREDIT_DEBIT_LOOKUP_MAX_REQUEST_IDS,
} from '../constants/credit-debit-lookup.constants';
import {
  CREDIT_REQUEST_ID_MAX_LENGTH,
  CREDIT_USER_ID_MAX_LENGTH,
} from '../constants/credit.constants';

const group = z.strictObject({
  key: z.string().min(1).max(CREDIT_DEBIT_LOOKUP_KEY_MAX_LENGTH),
  requestIds: z
    .array(z.string().min(1).max(CREDIT_REQUEST_ID_MAX_LENGTH))
    .min(1)
    .max(CREDIT_DEBIT_LOOKUP_MAX_REQUEST_IDS),
});

export const creditDebitLookupSchema = z.strictObject({
  userId: z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH),
  /** No hold asked about is older: it keeps the read on the (user, time) index. */
  since: z.iso.datetime(),
  groups: z
    .array(group)
    .min(1)
    .max(CREDIT_DEBIT_LOOKUP_MAX_GROUPS)
    .refine(
      (groups) =>
        groups.reduce((total, item) => total + item.requestIds.length, 0) <=
        CREDIT_DEBIT_LOOKUP_MAX_REQUEST_IDS,
      'too many request ids',
    ),
});

export type CreditDebitLookupDto = z.infer<typeof creditDebitLookupSchema>;
