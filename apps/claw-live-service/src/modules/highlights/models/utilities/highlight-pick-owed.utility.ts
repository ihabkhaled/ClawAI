import { PaygSurface } from '@claw/shared-types';

import type { LiveOwedChargeInput } from '../../../billing/types/live-billing.types';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_WORKFLOW_PREFIX,
  HIGHLIGHT_PICK_OWED_FIRST_ATTEMPT_MS,
} from '../constants/highlight-models.constants';
import type { HighlightChatSettlement } from '../types/highlight-models.types';

/**
 * The owed-charge row of a usable reply whose hold chat left open: what the collector needs to take
 * the money if the charge is never confirmed. Null for a call auth does not meter.
 */
export function highlightPickOwedCharge(
  request: Pick<HighlightPickedModelRequest<unknown>, 'userId' | 'provider' | 'model' | 'stage'>,
  chatRequestId: string,
  settlement: HighlightChatSettlement,
): LiveOwedChargeInput | null {
  if (settlement.reservationId === null) return null;
  return {
    chargeKey: chatRequestId,
    userId: request.userId,
    surface: PaygSurface.HIGHLIGHT_MODELS,
    workflow: `${HIGHLIGHT_CHAT_WORKFLOW_PREFIX}${request.stage.toLowerCase()}`,
    microUsd: null,
    provider: request.provider,
    model: request.model,
    promptTokens: settlement.usage.promptTokens,
    completionTokens: settlement.usage.completionTokens,
    reservationId: settlement.reservationId,
    nextAttemptAt: new Date(Date.now() + HIGHLIGHT_PICK_OWED_FIRST_ATTEMPT_MS),
  };
}
