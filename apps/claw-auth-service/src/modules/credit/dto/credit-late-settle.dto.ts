import { z } from 'zod';

import { CreditLateSettleState } from '../enums/credit-late-settle-state.enum';

export const creditLateSettleQuerySchema = z.strictObject({
  state: z.enum(CreditLateSettleState).optional(),
});

export type CreditLateSettleQueryDto = z.infer<typeof creditLateSettleQuerySchema>;
