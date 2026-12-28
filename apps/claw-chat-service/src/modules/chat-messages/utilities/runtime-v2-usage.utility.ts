import { RUNTIME_V2_USAGE_EVENT } from '../constants/runtime-v2-usage.constants';
import type { RuntimeV2CallUsage, RuntimeV2UsageEventDraft } from '../types/runtime-v2-usage.types';

/**
 * Builds the usage event, or nothing when no number is a clean count.
 *
 * Zero is a real value (a free call) and is kept. A float, a negative, NaN or an
 * unsafe integer is a defect upstream, and the safe response is to leave that
 * number out rather than publish a rounded guess.
 */
export function buildRuntimeV2UsageEvent(
  usage: RuntimeV2CallUsage,
): RuntimeV2UsageEventDraft | null {
  const payload = Object.fromEntries(
    [
      ['costMicros', usage.costMicros],
      ['turnInputTokens', usage.inputTokens],
      ['turnOutputTokens', usage.outputTokens],
      ['turnCachedInputTokens', usage.cachedInputTokens],
    ].filter(([, value]) => Number.isSafeInteger(value) && Number(value) >= 0),
  );
  return Object.keys(payload).length === 0 ? null : { type: RUNTIME_V2_USAGE_EVENT, payload };
}
