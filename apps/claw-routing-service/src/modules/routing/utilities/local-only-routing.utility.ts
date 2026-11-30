import { RoutingRefusalCode } from '@claw/shared-types';

import { RoutingMode } from '../../../generated/prisma';
import {
  CLOUD_FORWARDED_MODEL_TAG_PATTERN,
  LOCAL_ONLY_ROUTING_MODES,
  PRIVACY_FIRST_REFUSAL_REASON_TAG,
} from '../constants/local-only-routing.constants';
import { UNAVAILABLE_MODEL, UNAVAILABLE_PROVIDER } from '../constants/routing.constants';
import type { InstalledModelInfo } from '../types/installed-model.types';
import type { RoutingDecisionResult } from '../types/routing.types';

export function isLocalOnlyRoutingMode(mode: RoutingMode | string | null | undefined): boolean {
  return (LOCAL_ONLY_ROUTING_MODES as ReadonlySet<string>).has(mode ?? '');
}

/**
 * True when nothing after the decision may send its prompt elsewhere: a privacy mode, or a
 * decision routing kept on the machine on purpose.
 */
export function mustStayOnPremise(
  decision: Pick<RoutingDecisionResult, 'routingMode' | 'privacyClass'>,
): boolean {
  return isLocalOnlyRoutingMode(decision.routingMode) || decision.privacyClass === 'local';
}

/** The installed models that run on the operator's hardware. */
export function onPremiseModels(installed: readonly InstalledModelInfo[]): InstalledModelInfo[] {
  return installed.filter(
    (model) => !CLOUD_FORWARDED_MODEL_TAG_PATTERN.test(`${model.name}:${model.tag}`),
  );
}

/** A model installed only to make routing decisions, not to answer. */
export function isRouterOnlyLocalModel(model: InstalledModelInfo): boolean {
  return model.roles.includes('ROUTER') || (model.category ?? '').toUpperCase() === 'ROUTING';
}

/**
 * Privacy-first with no local model: an honest refusal with its own code and no fallback chain,
 * so there is nothing for any caller to dial. `privacyClass: local` keeps every later step from
 * replacing it with a cloud model.
 */
export function buildPrivacyRefusalDecision(): RoutingDecisionResult {
  return {
    selectedProvider: UNAVAILABLE_PROVIDER,
    selectedModel: UNAVAILABLE_MODEL,
    routingMode: RoutingMode.PRIVACY_FIRST,
    confidence: 0,
    reasonTags: ['privacy_first', 'local_unavailable', PRIVACY_FIRST_REFUSAL_REASON_TAG],
    privacyClass: 'local',
    costClass: 'free',
    fallbackChain: [],
    routingRefusalCode: RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL,
  };
}
