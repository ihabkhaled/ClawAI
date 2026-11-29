import {
  HIGHLIGHT_CHARGE_KEY_PREFIX,
  HIGHLIGHT_MODEL_REQUEST_KEY_PREFIX,
} from '../constants/highlight-charge-key.constants';

// Idempotency ids carry no attempt number, so a retry reuses the same id. For the fixed-price keys
// (analysis, render) that is what stops a second charge. A picked-model call is different: its
// request id alone does not (auth reuses only an open hold), so the model gateway also keeps the
// answered call in `highlight_model_calls` and replays it (see ModelGatewayPort.invokePicked).

/**
 * One OBSERVE unit is exactly one charge block (see HIGHLIGHT_ANALYSIS_BLOCK_MINUTES). The key names
 * the unit's source range in whole seconds, so a block that was split to fit the hold's lifetime
 * gets one distinct key per part, and a re-planned job names the same ranges again.
 */
export function highlightAnalysisChargeKey(
  jobId: string,
  startSecond: number,
  endSecond: number,
): string {
  if (!Number.isSafeInteger(startSecond) || !Number.isSafeInteger(endSecond)) {
    throw new RangeError('analysis range must be whole seconds');
  }
  if (startSecond < 0 || endSecond <= startSecond) {
    throw new RangeError('analysis range must be non-empty and non-negative');
  }
  return `${HIGHLIGHT_CHARGE_KEY_PREFIX}:${jobId}:analysis:${String(startSecond)}-${String(endSecond)}`;
}

export function highlightRenderChargeKey(renditionId: string, renderVersion: number): string {
  return `${HIGHLIGHT_CHARGE_KEY_PREFIX}:${renditionId}:${String(renderVersion)}`;
}

export function highlightModelRequestId(jobId: string, unitKey: string, position: number): string {
  return `${HIGHLIGHT_MODEL_REQUEST_KEY_PREFIX}:${jobId}:${unitKey}:${String(position)}`;
}
