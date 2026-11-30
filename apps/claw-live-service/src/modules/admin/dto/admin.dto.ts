import { z } from 'zod';

import { ADMIN_USER_ID_PATTERN } from '../constants/admin.constants';

export const overviewQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((value) => value === 1 || value === 7 || value === 30, 'days must be 1, 7 or 30')
    .default(1),
});

export const runIdParamSchema = z.string().min(1).max(64);

export const userIdParamSchema = z.string().regex(ADMIN_USER_ID_PATTERN);

export type OverviewQuery = z.infer<typeof overviewQuerySchema>;
