import { FeatureAccessState, FeatureDenialReason } from '@claw/shared-types';
import { z } from 'zod';

/**
 * auth-service's 403 for a Thread the account may not create at all, as the generation service
 * forwards it. Only the reason and the state are trusted; the code and the words are rebuilt here.
 */
export const featureAccessRefusalSchema = z.object({
  code: z.enum(['FEATURE_NOT_PERMITTED', 'FEATURE_NOT_IN_PLAN', 'FEATURE_PLATFORM_CLOSED']),
  reason: z.nativeEnum(FeatureDenialReason),
  featureState: z.nativeEnum(FeatureAccessState),
});
