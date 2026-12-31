import {
  type DeepResearchEvidence,
  DeepResearchReportCallOutcome,
  type DeepResearchReportCallUsage,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import {
  DEEP_RESEARCH_BASE_PRICE_POLICY,
  DEEP_RESEARCH_GATEWAY_TIMEOUTS,
} from '../constants/deep-research.constants';
import { PROVIDER_REFUSALS } from '../constants/deep-research-report-funding.constants';
import type { LlmResponse } from '../types/execution.types';
import type { DeepResearchCallEnd } from '../types/deep-research-report-funding.types';

/** True when the provider refused the request with an error status: it answered nothing and bills nothing. */
export function isUnbilledRefusal(error: unknown): boolean {
  if (PROVIDER_REFUSALS.some((refusal) => error instanceof refusal)) {
    return true;
  }
  const status: unknown =
    error instanceof BusinessException ? Reflect.get(error, 'upstreamStatus') : undefined;
  return typeof status === 'number' && !DEEP_RESEARCH_GATEWAY_TIMEOUTS.has(status);
}

/**
 * The tokens of a reply in the four parts they are priced by. `inputTokens` is the whole prompt with the cached parts
 * in it, and hidden thinking may be reported apart from the output: neither may be counted twice or lost.
 */
export function callUsageOf(response: LlmResponse): DeepResearchReportCallUsage | undefined {
  if (response.inputTokens === undefined && response.outputTokens === undefined) {
    return undefined;
  }
  const cached = response.cachedPromptTokens ?? 0;
  const written = response.cacheCreationPromptTokens ?? 0;
  return {
    inputTokens: Math.max(0, (response.inputTokens ?? 0) - cached - written),
    cachedInputTokens: cached,
    cacheWriteInputTokens: written,
    outputTokens: (response.outputTokens ?? 0) + (response.unreportedOutputTokens ?? 0),
  };
}

/**
 * How a call that came back ended. Without its token counts its cost is unknown, so the money stays held. A call the
 * owner stopped is the owner's to pay for as far as it got; any other unusable one is ours.
 */
export function callEndOf(
  response: LlmResponse,
  usable: boolean,
  stoppedByOwner: boolean,
): DeepResearchCallEnd {
  if (response.requestNeverSent === true) {
    return { outcome: DeepResearchReportCallOutcome.NOT_SENT };
  }
  const usage = callUsageOf(response);
  if (usage === undefined) {
    return { outcome: DeepResearchReportCallOutcome.UNUSABLE };
  }
  if (usable) {
    return { outcome: DeepResearchReportCallOutcome.ANSWERED, usage };
  }
  return {
    outcome: stoppedByOwner
      ? DeepResearchReportCallOutcome.STOPPED_BY_OWNER
      : DeepResearchReportCallOutcome.UNUSABLE,
    usage,
  };
}

/**
 * True when the job's price rule makes the job pay for its report: every model call then needs a grant from
 * research-service, and a writer that cannot ask for one must refuse before it calls a model.
 */
export function needsFundingGrant(
  evidence: Pick<DeepResearchEvidence, 'pricePolicyVersion'>,
): boolean {
  return (
    (evidence.pricePolicyVersion ?? DEEP_RESEARCH_BASE_PRICE_POLICY) >
    DEEP_RESEARCH_BASE_PRICE_POLICY
  );
}
