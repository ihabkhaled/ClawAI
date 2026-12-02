import type { HighlightModelRef } from '@claw/shared-types';

import { HIGHLIGHT_PICK_REPLACEMENT_SUFFIX } from '../../contracts/constants/highlight-model-call.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightModelFailure,
  HighlightModelResult,
} from '../../contracts/types/highlight-model.types';
import { HIGHLIGHT_FALLBACK_ACCOUNT_CODES } from '../constants/highlight-fallback.constants';
import type { HighlightPickLevel } from '../types/highlight-fallback.types';
import { highlightPickKey } from './highlight-pick.utility';

/**
 * The request id one level of a pick is asked under: the pick keeps its own id, replacement N adds
 * `:fN`. A recorded reply, a spend reservation and a platform dial count are each tied to it, so a
 * replacement never reuses what the failed model's attempt left behind.
 */
export function highlightLevelRequestId(requestId: string, level: number): string {
  return level === 0
    ? requestId
    : `${requestId}${HIGHLIGHT_PICK_REPLACEMENT_SUFFIX}${String(level)}`;
}

/** A model as a set member: provider names compare without case, model ids exactly. */
export function highlightFallbackKey(ref: HighlightModelRef): string {
  return highlightPickKey({ provider: ref.provider.toUpperCase(), model: ref.model });
}

export function isHighlightLevelFailure<TReply>(
  result: HighlightModelResult<TReply>,
): result is HighlightModelFailure {
  return (
    (result.kind === HighlightModelResultKind.TRANSIENT ||
      result.kind === HighlightModelResultKind.INVALID_REPLY ||
      result.kind === HighlightModelResultKind.REFUSED) &&
    typeof result.pickFault === 'string' &&
    result.pickFault.length > 0
  );
}

/** What the caller sees of a failure: the kind and the code, never why the pick failed. */
export function highlightPlainFailure(failure: HighlightModelFailure): HighlightModelFailure {
  return { kind: failure.kind, errorCode: failure.errorCode };
}

/** The whole account at the provider is out of money: none of its models is tried again. */
export function isHighlightAccountFault(faultCode: string): boolean {
  return HIGHLIGHT_FALLBACK_ACCOUNT_CODES.includes(faultCode);
}

export function highlightLevelOf(
  ref: HighlightModelRef,
  index: number,
  supportsVision: boolean,
): HighlightPickLevel {
  return { provider: ref.provider, model: ref.model, index, supportsVision };
}
