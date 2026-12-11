import { PaygSurface } from '@claw/shared-types';

import { LIVE_OWED_FIRST_ATTEMPT_MS } from '../../billing/constants/live-billing.constants';
import type { LiveOwedChargeInput } from '../../billing/types/live-billing.types';
import { ENHANCE_WORKFLOW } from '../constants/enhance.constants';
import type { GenerateResult, ModelRef } from '../types/enhance.types';

/**
 * The owed-charge row of a delivered answer whose charge chat did not confirm, else null. chat states
 * a cost only for a settled pay-as-you-go call, so "no cost" also covers a subscriber who was
 * charged and a user nobody meters: the collector asks auth's wallet record before it takes anything.
 */
export function enhanceOwedCharge(
  userId: string,
  requestId: string,
  ref: ModelRef,
  answer: GenerateResult,
): LiveOwedChargeInput | null {
  if (answer.costMicroUsd !== undefined || answer.usage === undefined) return null;
  return {
    chargeKey: requestId,
    userId,
    surface: PaygSurface.LIVE_ENHANCE,
    workflow: ENHANCE_WORKFLOW,
    microUsd: null,
    provider: ref.provider,
    model: ref.model,
    ...answer.usage,
    nextAttemptAt: new Date(Date.now() + LIVE_OWED_FIRST_ATTEMPT_MS),
  };
}
