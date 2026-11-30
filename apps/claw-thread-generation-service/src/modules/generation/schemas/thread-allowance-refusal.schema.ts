import { FeatureAccessState, FeatureDenialReason } from '@claw/shared-types';
import { z } from 'zod';

/** The code auth-service puts on the 403 that says a plan feature a Thread needs is used up or held. */
export const THREAD_ALLOWANCE_UNAVAILABLE_CODE = 'THREAD_ALLOWANCE_UNAVAILABLE';

/** auth-service's 403 for an account whose role or plan may not create a Thread at all. */
export const threadFeatureAccessRefusalSchema = z.object({
  statusCode: z.literal(403),
  code: z.enum(['FEATURE_NOT_PERMITTED', 'FEATURE_NOT_IN_PLAN', 'FEATURE_PLATFORM_CLOSED']),
  message: z.string().min(1).max(1000),
  feature: z.string().min(1).max(64),
  featureState: z.nativeEnum(FeatureAccessState),
  reason: z.nativeEnum(FeatureDenialReason),
});

/**
 * The body of that 403. `used`, `limit` and `window` say how much is used and when it renews;
 * `reason` tells that apart from a feature the plan switches off (`FEATURE_DISABLED`).
 */
export const threadAllowanceRefusalSchema = z.object({
  code: z.literal(THREAD_ALLOWANCE_UNAVAILABLE_CODE),
  message: z.string().min(1).max(1000),
  feature: z.string().min(1).max(64),
  reason: z.string().min(1).max(64),
  used: z.number().int().nonnegative().safe(),
  limit: z.number().int().nonnegative().safe(),
  window: z.string().max(64).nullable().optional(),
});
