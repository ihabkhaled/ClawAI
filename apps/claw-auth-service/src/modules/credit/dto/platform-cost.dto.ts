import { PaygSurface } from '@claw/shared-types';
import { z } from 'zod';

import {
  CREDIT_MODEL_MAX_LENGTH,
  CREDIT_PROVIDER_MAX_LENGTH,
  CREDIT_REQUEST_ID_MAX_LENGTH,
  CREDIT_USER_ID_MAX_LENGTH,
  PLATFORM_COST_MICRO_USD_MAX,
} from '../constants/credit.constants';

export const platformCostSchema = z.object({
  userId: z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH),
  requestId: z.string().min(1).max(CREDIT_REQUEST_ID_MAX_LENGTH),
  provider: z.string().min(1).max(CREDIT_PROVIDER_MAX_LENGTH),
  model: z.string().min(1).max(CREDIT_MODEL_MAX_LENGTH),
  surface: z.nativeEnum(PaygSurface),
  costMicroUsd: z.number().int().min(0).max(PLATFORM_COST_MICRO_USD_MAX),
  occurredAt: z.string().datetime(),
});
export type PlatformCostDto = z.infer<typeof platformCostSchema>;

export const mayStartSchema = z.object({
  userId: z.string().min(1).max(CREDIT_USER_ID_MAX_LENGTH),
  provider: z.string().min(1).max(CREDIT_PROVIDER_MAX_LENGTH).optional(),
  surface: z.nativeEnum(PaygSurface).optional(),
  expectedCostMicroUsd: z.number().int().min(0).max(PLATFORM_COST_MICRO_USD_MAX).optional(),
});
export type MayStartDto = z.infer<typeof mayStartSchema>;
