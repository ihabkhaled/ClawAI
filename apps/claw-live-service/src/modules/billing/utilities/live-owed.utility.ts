import type {
  PaygFinalizeCalls,
  PaygFinalizeUsage,
  PaygReserveInput,
} from '@claw/shared-entitlements';
import type { PaygSurface } from '@claw/shared-types';

import type { LiveOwedCharge } from '../../../generated/prisma';
import {
  LIVE_OWED_FORGIVE_AFTER_MS,
  LIVE_OWED_FORGIVE_MARGIN_MS,
  LIVE_PAYG_OUTPUT_TOKENS,
} from '../constants/live-billing.constants';
import { LIVE_OWED_PAYG_LABELS } from '../constants/live-owed-labels.constants';
import type { LiveOwedAmount, LiveOwedTokenCall } from '../types/live-billing.types';

/** A charge created after this is still collected; an older one is left to be forgiven. */
export function owedCollectableAfter(now: Date): Date {
  return new Date(now.getTime() - LIVE_OWED_FORGIVE_AFTER_MS);
}

/** A charge created at or before this is forgiven now. */
export function owedForgivableUpTo(now: Date): Date {
  return new Date(now.getTime() - LIVE_OWED_FORGIVE_AFTER_MS - LIVE_OWED_FORGIVE_MARGIN_MS);
}

/** The model call of a token-priced row, or null for a fixed-price one. */
export function owedTokenCall(row: LiveOwedCharge): LiveOwedTokenCall | null {
  const { provider, model, promptTokens, completionTokens } = row;
  if (provider === null || model === null) return null;
  if (promptTokens === null || completionTokens === null) return null;
  return { provider, model, promptTokens, completionTokens };
}

/** The hold that collects this row, or null for a fixed-price surface nobody labelled. */
export function owedReserveInput(
  row: LiveOwedCharge,
  amount: LiveOwedAmount,
): PaygReserveInput | null {
  const base = {
    userId: row.userId,
    requestId: row.chargeKey,
    surface: row.surface as PaygSurface,
    ...(row.workflow === null ? {} : { workflow: row.workflow }),
    cachedPromptTokens: 0,
  };
  if ('call' in amount) {
    const { provider, model, promptTokens, completionTokens } = amount.call;
    return {
      ...base,
      provider,
      model,
      promptTokens,
      requestedMaxOutputTokens: Math.max(1, completionTokens),
    };
  }
  const labels = LIVE_OWED_PAYG_LABELS.get(row.surface);
  if (labels === undefined) return null;
  return {
    ...base,
    ...labels,
    promptTokens: 0,
    requestedMaxOutputTokens: LIVE_PAYG_OUTPUT_TOKENS,
    fixedCostMicroUsd: Number(amount.fixedMicroUsd),
  };
}

export function owedFinalizeUsage(amount: LiveOwedAmount): PaygFinalizeUsage {
  const call = 'call' in amount ? amount.call : null;
  return {
    promptTokens: call?.promptTokens ?? 0,
    completionTokens: call?.completionTokens ?? 0,
    cachedPromptTokens: 0,
    reasoningTokens: 0,
  };
}

export function owedFinalizeCalls(amount: LiveOwedAmount): PaygFinalizeCalls {
  return 'call' in amount ? {} : { fixedCostMicroUsd: Number(amount.fixedMicroUsd) };
}
