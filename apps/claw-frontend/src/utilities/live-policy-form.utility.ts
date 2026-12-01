import {
  LIVE_CONTEXT_BRIEF_DEFAULTS,
  LIVE_CONTEXT_BRIEF_FIELDS,
  LIVE_PLAN_CONCURRENT_SESSIONS_LIMIT,
  LIVE_RECORDED_VIDEO_DEFAULT_SECONDS,
  LIVE_RECORDED_VIDEO_MAX_MINUTES,
  LIVE_SECONDS_PER_MINUTE,
  LIVE_SERVER_PULL_PLATFORMS,
  LIVE_TWITCH_CLIENT_ID_PATTERN,
} from '@/constants/live.constants';
import { LiveModelChainKind } from '@/enums/live-model-chain.enum';
import { LiveContextBriefField, LivePlanField, LivePolicyNumberField } from '@/enums/live.enum';
import type {
  LiveContextBrief,
  LivePlanFormRow,
  LivePlanPolicy,
  LivePolicyConfig,
  LivePolicyFormResult,
  LivePolicyFormValues,
} from '@/types/live-admin.types';
import {
  liveInvalidModelChain,
  liveModelChainsFromConfig,
} from '@/utilities/live-model-chain.utility';
import { microUsdToUsdInput, usdInputToMicroUsd } from '@/utilities/micro-usd-input.utility';
import { platformModelRefsWithStyles } from '@/utilities/platform-model-chain.utility';

const WHOLE_NUMBER_PATTERN = /^\d+$/u;

/** Seconds as the minutes an admin edits; fractional minutes stay exact (90 s → "1.5"). */
export function liveSecondsToMinutesInput(seconds: number): string {
  return String(seconds / LIVE_SECONDS_PER_MINUTE);
}

/** Typed minutes as whole seconds, or null when not a non-negative number. */
export function liveMinutesInputToSeconds(value: string): number | null {
  const trimmed = value.trim();
  const [whole = '', fraction, ...rest] = trimmed.split('.');
  const fractionValid = fraction === undefined || WHOLE_NUMBER_PATTERN.test(fraction);
  if (rest.length > 0 || !WHOLE_NUMBER_PATTERN.test(whole) || !fractionValid) {
    return null;
  }
  const seconds = Math.round(Number(trimmed) * LIVE_SECONDS_PER_MINUTE);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

export function liveWholeNumberInput(value: string): number | null {
  const trimmed = value.trim();
  if (!WHOLE_NUMBER_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Recorded-video minutes within live-service's ceiling, as seconds; null when invalid. */
function recordedSecondsInput(value: string): number | null {
  const seconds = liveMinutesInputToSeconds(value);
  return seconds !== null && seconds <= LIVE_RECORDED_VIDEO_MAX_MINUTES * LIVE_SECONDS_PER_MINUTE
    ? seconds
    : null;
}

export function livePlanToRow(plan: string, policy: LivePlanPolicy): LivePlanFormRow {
  return {
    plan,
    freeMinutes: liveSecondsToMinutesInput(policy.freeSecondsPerMonth),
    paidUsdPerMinute: microUsdToUsdInput(policy.paidMicroUsdPerMinute),
    recordedVideoMinutes:
      policy.recordedVideoMaxSeconds === undefined
        ? ''
        : liveSecondsToMinutesInput(policy.recordedVideoMaxSeconds),
    concurrentSessions:
      policy.maxConcurrentSessions === undefined ? '' : String(policy.maxConcurrentSessions),
  };
}

function contextBriefTexts(brief: LiveContextBrief): Record<LiveContextBriefField, string> {
  return {
    [LiveContextBriefField.MAX_KEYWORDS]: String(brief.maxKeywords),
    [LiveContextBriefField.MAX_QUERIES]: String(brief.maxQueries),
    [LiveContextBriefField.RESEARCH_DEPTH]: String(brief.researchDepth),
    [LiveContextBriefField.REFRESH_SECONDS]: String(brief.refreshSeconds),
    [LiveContextBriefField.MIN_TRANSCRIPT_CHARS]: String(brief.minTranscriptChars),
  };
}

export function livePolicyToFormValues(config: LivePolicyConfig): LivePolicyFormValues {
  const brief = config.contextBrief ?? LIVE_CONTEXT_BRIEF_DEFAULTS;
  return {
    featureEnabled: config.featureEnabled,
    killSwitch: config.killSwitch,
    // A version saved before server pull existed has no list: the server's default (all) applies.
    serverPullPlatforms: [...(config.serverPullPlatforms ?? LIVE_SERVER_PULL_PLATFORMS)],
    visionBilling: config.visionBilling,
    twitchClientId: config.twitchClientId ?? '',
    recordedVideoMaxMinutes: liveSecondsToMinutesInput(
      config.recordedVideoMaxSeconds ?? LIVE_RECORDED_VIDEO_DEFAULT_SECONDS,
    ),
    contextBriefEnabled: brief.enabled,
    contextBrief: contextBriefTexts(brief),
    plans: Object.entries(config.plans).map(([plan, policy]) => livePlanToRow(plan, policy)),
    defaultPlan: livePlanToRow('', config.defaultPlan),
    graceSeconds: String(config.graceSeconds),
    maxActiveStreams: String(config.maxActiveStreams),
    maxSessionsPerUser: String(config.maxSessionsPerUser),
    sessionsPerUserPerHour: String(config.sessionsPerUserPerHour),
    dailyBudgetUsd: microUsdToUsdInput(config.dailyBudgetMicroUsd),
    budgetSoftStopPercent: String(config.budgetSoftStopPercent),
    modelChains: liveModelChainsFromConfig(config),
    note: '',
  };
}

/** The two optional per-plan limits: blank leaves the key OUT (the platform-wide value applies). */
function planLimits(row: LivePlanFormRow): Partial<LivePlanPolicy> | LivePlanField {
  const limits: Partial<LivePlanPolicy> = {};
  if (row.recordedVideoMinutes.trim() !== '') {
    const seconds = recordedSecondsInput(row.recordedVideoMinutes);
    if (seconds === null) {
      return LivePlanField.RECORDED_VIDEO_MINUTES;
    }
    limits.recordedVideoMaxSeconds = seconds;
  }
  if (row.concurrentSessions.trim() !== '') {
    const sessions = liveWholeNumberInput(row.concurrentSessions);
    if (sessions === null || sessions < 1 || sessions > LIVE_PLAN_CONCURRENT_SESSIONS_LIMIT) {
      return LivePlanField.CONCURRENT_SESSIONS;
    }
    limits.maxConcurrentSessions = sessions;
  }
  return limits;
}

/** A plan row back to the policy. Keys this editor does not know are kept as loaded. */
function rowToPlan(
  row: LivePlanFormRow,
  base: LivePlanPolicy | undefined,
): LivePlanPolicy | string {
  const freeSecondsPerMonth = liveMinutesInputToSeconds(row.freeMinutes);
  if (freeSecondsPerMonth === null) {
    return LivePlanField.FREE_MINUTES;
  }
  const paidMicroUsdPerMinute = usdInputToMicroUsd(row.paidUsdPerMinute);
  if (paidMicroUsdPerMinute === null || paidMicroUsdPerMinute === undefined) {
    return LivePlanField.PAID_USD_PER_MINUTE;
  }
  const limits = planLimits(row);
  if (typeof limits === 'string') {
    return limits;
  }
  const kept: Record<string, unknown> = { ...base };
  delete kept['recordedVideoMaxSeconds'];
  delete kept['maxConcurrentSessions'];
  return { ...kept, freeSecondsPerMonth, paidMicroUsdPerMinute, ...limits };
}

function buildPlans(
  values: LivePolicyFormValues,
  base: LivePolicyConfig,
):
  | { plans: Record<string, LivePlanPolicy>; defaultPlan: LivePlanPolicy }
  | { invalidField: string } {
  const plans: Record<string, LivePlanPolicy> = {};
  for (const row of values.plans) {
    const stored = Object.entries(base.plans).find(([slug]) => slug === row.plan)?.[1];
    const plan = rowToPlan(row, stored);
    if (typeof plan === 'string') {
      return { invalidField: `plans.${row.plan}.${plan}` };
    }
    plans[row.plan] = plan;
  }
  const defaultPlan = rowToPlan(values.defaultPlan, base.defaultPlan);
  return typeof defaultPlan === 'string'
    ? { invalidField: `plans..${defaultPlan}` }
    : { plans, defaultPlan };
}

function buildNumbers(
  values: LivePolicyFormValues,
): { numbers: Partial<Record<LivePolicyNumberField, number>> } | { invalidField: string } {
  const wholeFields = [
    LivePolicyNumberField.GRACE_SECONDS,
    LivePolicyNumberField.MAX_ACTIVE_STREAMS,
    LivePolicyNumberField.MAX_SESSIONS_PER_USER,
    LivePolicyNumberField.SESSIONS_PER_USER_PER_HOUR,
    LivePolicyNumberField.BUDGET_SOFT_STOP_PERCENT,
  ] as const;
  const numbers: Partial<Record<LivePolicyNumberField, number>> = {};
  for (const field of wholeFields) {
    const parsed = liveWholeNumberInput(values[field]);
    if (parsed === null) {
      return { invalidField: field };
    }
    numbers[field] = parsed;
  }
  const recorded = recordedSecondsInput(values.recordedVideoMaxMinutes);
  if (recorded === null) {
    return { invalidField: LivePolicyNumberField.RECORDED_VIDEO_MAX_MINUTES };
  }
  numbers[LivePolicyNumberField.RECORDED_VIDEO_MAX_MINUTES] = recorded;
  return { numbers };
}

function buildContextBrief(
  values: LivePolicyFormValues,
): { brief: LiveContextBrief } | { invalidField: string } {
  const brief: LiveContextBrief = {
    ...LIVE_CONTEXT_BRIEF_DEFAULTS,
    enabled: values.contextBriefEnabled,
  };
  for (const option of LIVE_CONTEXT_BRIEF_FIELDS) {
    const parsed = liveWholeNumberInput(values.contextBrief[option.field]);
    if (parsed === null || parsed < option.min || parsed > option.max) {
      return { invalidField: `contextBrief.${option.field}` };
    }
    brief[option.field] = parsed;
  }
  return { brief };
}

/** Twitch's id: a blank one is left out (the server's own value applies). */
function withTwitchClientId(config: LivePolicyConfig, typed: string): LivePolicyConfig {
  const next: LivePolicyConfig = { ...config };
  delete next.twitchClientId;
  return typed === '' ? next : { ...next, twitchClientId: typed };
}

function invalid(invalidField: string): LivePolicyFormResult {
  return { config: null, invalidField };
}

/**
 * Form values back to the stored policy: minutes → seconds, dollars → integer micro-USD. Keys the
 * editor does not know are carried over from `base`.
 */
export function liveFormValuesToPolicy(
  values: LivePolicyFormValues,
  base: LivePolicyConfig,
): LivePolicyFormResult {
  const plans = buildPlans(values, base);
  if ('invalidField' in plans) {
    return invalid(plans.invalidField);
  }
  const built = buildNumbers(values);
  if ('invalidField' in built) {
    return invalid(built.invalidField);
  }
  const dailyBudgetMicroUsd = usdInputToMicroUsd(values.dailyBudgetUsd);
  if (dailyBudgetMicroUsd === null || dailyBudgetMicroUsd === undefined) {
    return invalid(LivePolicyNumberField.DAILY_BUDGET_USD);
  }
  const brief = buildContextBrief(values);
  if ('invalidField' in brief) {
    return invalid(brief.invalidField);
  }
  const twitchClientId = values.twitchClientId.trim();
  if (!LIVE_TWITCH_CLIENT_ID_PATTERN.test(twitchClientId)) {
    return invalid('twitchClientId');
  }
  const invalidChain = liveInvalidModelChain(values.modelChains);
  if (invalidChain !== null) {
    return invalid(invalidChain);
  }
  const chains = values.modelChains;
  const { numbers } = built;
  const config: LivePolicyConfig = {
    ...base,
    featureEnabled: values.featureEnabled,
    killSwitch: values.killSwitch,
    serverPullPlatforms: LIVE_SERVER_PULL_PLATFORMS.filter((platform) =>
      values.serverPullPlatforms.includes(platform),
    ),
    visionBilling: values.visionBilling,
    recordedVideoMaxSeconds: numbers.recordedVideoMaxMinutes ?? base.recordedVideoMaxSeconds,
    contextBrief: brief.brief,
    plans: plans.plans,
    defaultPlan: plans.defaultPlan,
    graceSeconds: numbers.graceSeconds ?? base.graceSeconds,
    maxActiveStreams: numbers.maxActiveStreams ?? base.maxActiveStreams,
    maxSessionsPerUser: numbers.maxSessionsPerUser ?? base.maxSessionsPerUser,
    sessionsPerUserPerHour: numbers.sessionsPerUserPerHour ?? base.sessionsPerUserPerHour,
    dailyBudgetMicroUsd,
    budgetSoftStopPercent: numbers.budgetSoftStopPercent ?? base.budgetSoftStopPercent,
    // The request style is the connector's, never what was stored (rules/71).
    summaryModelChain: platformModelRefsWithStyles(chains[LiveModelChainKind.SUMMARY]),
    visionModelChain: platformModelRefsWithStyles(chains[LiveModelChainKind.VISION]),
    councilModelChain: platformModelRefsWithStyles(chains[LiveModelChainKind.COUNCIL]),
  };
  return { invalidField: null, config: withTwitchClientId(config, twitchClientId) };
}
