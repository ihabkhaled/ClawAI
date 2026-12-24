import { RoutingMode } from '@claw/shared-types';

import {
  VENDOR_CODE_SESSIONS_PER_ANSWER,
  VENDOR_TOOL_SUPPORT,
  VENDOR_TOOL_SURFACES,
} from '../constants/vendor-tool.constants';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import {
  VendorToolBilling,
  VendorToolDenyReason,
  VendorToolKind,
} from '../enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolDecision,
  VendorToolRequest,
  VendorToolSettingReader,
  VendorToolSettings,
} from '../types/vendor-tool.types';
import { holdMicroUsd, rateForKind } from './vendor-tool-price.utility';

const PRIVACY_MODES: ReadonlySet<RoutingMode> = new Set([
  RoutingMode.LOCAL_ONLY,
  RoutingMode.PRIVACY_FIRST,
]);

export function buildVendorToolSettings(read: VendorToolSettingReader): VendorToolSettings {
  return {
    allEnabled: read('chat.vendorToolsEnabled') === true,
    freePlanEnabled: read('chat.vendorToolsFreePlanEnabled') === true,
    webSearchEnabled: read('chat.vendorWebSearchEnabled') === true,
    codeExecutionEnabled: read('chat.vendorCodeExecutionEnabled') === true,
    webSearchesPerAnswer: Number(read('chat.vendorWebSearchesPerAnswer')),
    codeRunsPerAnswer: Number(read('chat.vendorCodeRunsPerAnswer')),
    resultTokensPerUse: Number(read('chat.vendorToolResultTokensPerUse')),
    maxSources: Number(read('chat.vendorToolMaxSources')),
    webFetchMaxContentTokens: Number(read('chat.vendorWebFetchMaxContentTokens')),
  };
}

function maxUsesFor(kind: VendorToolKind, settings: VendorToolSettings): number {
  const raw =
    kind === VendorToolKind.WEB_SEARCH ? settings.webSearchesPerAnswer : settings.codeRunsPerAnswer;
  return Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
}

function denied(kind: VendorToolKind, reason: VendorToolDenyReason): VendorToolDecision {
  return { allowed: false, kind, reason };
}

/**
 * Whether one vendor tool may ride on this model call, and with what cap and hold. Pure: the first failing check
 * names the reason, and an unreadable price, a missing cap or a surface not listed all refuse (never free, never open).
 * ON for paid plans; OFF in Deep research, the coding agent and the privacy modes.
 */
export function decideVendorTool(request: VendorToolRequest): VendorToolDecision {
  const { kind, settings } = request;
  if (!settings.allEnabled) return denied(kind, VendorToolDenyReason.ALL_OFF);
  const surface = request.surface ?? ChatSurface.CHAT;
  if (!VENDOR_TOOL_SURFACES.has(surface)) return denied(kind, VendorToolDenyReason.SURFACE);
  if (
    request.localOnlyThread ||
    (request.routingMode !== undefined && PRIVACY_MODES.has(request.routingMode))
  ) {
    return denied(kind, VendorToolDenyReason.PRIVACY_MODE);
  }
  if (request.codingAgent) return denied(kind, VendorToolDenyReason.CODING_AGENT);
  if (!request.answerCall) return denied(kind, VendorToolDenyReason.NOT_AN_ANSWER);
  if (kind === VendorToolKind.WEB_SEARCH && request.webOff) {
    return denied(kind, VendorToolDenyReason.WEB_OFF);
  }
  if (kind === VendorToolKind.WEB_SEARCH && request.connectedApp) {
    return denied(kind, VendorToolDenyReason.CONNECTED_APP);
  }
  if (request.otherToolsOffered) return denied(kind, VendorToolDenyReason.OTHER_TOOLS);
  if (!request.paidPlan && !settings.freePlanEnabled) {
    return denied(kind, VendorToolDenyReason.PLAN);
  }
  const switchedOn =
    kind === VendorToolKind.WEB_SEARCH ? settings.webSearchEnabled : settings.codeExecutionEnabled;
  if (!switchedOn) return denied(kind, VendorToolDenyReason.TOOL_OFF);
  // Our own search already ran for this turn: a second, paid search would repeat it. Code may still run.
  if (kind === VendorToolKind.WEB_SEARCH && request.ownSearchRan) {
    return denied(kind, VendorToolDenyReason.OWN_SEARCH);
  }
  const support = Reflect.get(VENDOR_TOOL_SUPPORT, request.provider.trim().toUpperCase()) as
    (typeof VENDOR_TOOL_SUPPORT)[string] | undefined;
  if (support === undefined || !(kind in support)) {
    return denied(kind, VendorToolDenyReason.PROVIDER_UNSUPPORTED);
  }
  const rate = rateForKind(request.rates, kind);
  if (rate === null) return denied(kind, VendorToolDenyReason.UNPRICED);
  const maxUses = maxUsesFor(kind, settings);
  if (maxUses === 0) return denied(kind, VendorToolDenyReason.NO_ALLOWANCE);
  // OpenAI bills a code container per session, and one answer opens one: its hold is one session, not one per run.
  const billing =
    kind === VendorToolKind.CODE_EXECUTION && request.provider.trim().toUpperCase() === 'OPENAI'
      ? VendorToolBilling.PER_SESSION
      : VendorToolBilling.PER_USE;
  const hold = holdMicroUsd(
    rate,
    billing === VendorToolBilling.PER_SESSION ? VENDOR_CODE_SESSIONS_PER_ANSWER : maxUses,
  );
  if (!Number.isSafeInteger(hold)) return denied(kind, VendorToolDenyReason.UNPRICED);
  return {
    allowed: true,
    kind,
    maxUses,
    capField: Reflect.get(support, kind) ?? null,
    billing,
    unitPriceMicroUsd: rate,
    holdMicroUsd: hold,
  };
}

/**
 * Claude runs code for free when a web search or fetch of version 20260209 or later is in the same request (ours is
 * 20260318). So a code tool that rides next to an allowed search holds and settles nothing; alone, it is paid.
 */
export function freeCodeNextToSearch(
  provider: string,
  allowed: ReadonlyArray<VendorToolAllowed>,
): VendorToolAllowed[] {
  const searchRides = allowed.some((tool) => tool.kind === VendorToolKind.WEB_SEARCH);
  return provider.trim().toUpperCase() === 'ANTHROPIC' && searchRides
    ? allowed.map((tool) =>
        tool.kind === VendorToolKind.CODE_EXECUTION
          ? { ...tool, billing: VendorToolBilling.FREE_WITH_SEARCH, holdMicroUsd: 0 }
          : tool,
      )
    : [...allowed];
}

/** Both tools at once: the decisions plus the single hold to take before the call. */
export function decideVendorTools(
  base: Omit<VendorToolRequest, 'kind'>,
  kinds: readonly VendorToolKind[],
): { decisions: VendorToolDecision[]; holdMicroUsd: number } {
  const decisions = kinds.map((kind) => decideVendorTool({ ...base, kind }));
  const holdTotal = decisions.reduce(
    (sum, decision) => (decision.allowed ? sum + decision.holdMicroUsd : sum),
    0,
  );
  return { decisions, holdMicroUsd: holdTotal };
}
