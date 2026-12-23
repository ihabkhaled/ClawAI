import { z } from 'zod';

import { PLAN_FILE_ALLOWANCE_DEFAULT } from '../constants/plan-file-allowance.constants';

/** A per-UTC-day file cap: null = unlimited, 0 = off. */
export const planFilesPerDaySchema = z.number().int().min(0).max(100_000).nullable();

/** On an update, DEFAULT removes the plan's own number, so the platform default applies again. */
export const planFilesPerDayChangeSchema = z.union([
  planFilesPerDaySchema,
  z.literal(PLAN_FILE_ALLOWANCE_DEFAULT),
]);
