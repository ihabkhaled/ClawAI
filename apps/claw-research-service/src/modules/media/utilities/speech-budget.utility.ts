import {
  SPEECH_ITEM_MAX_COST_MICRO_USD,
  SPEECH_ITEM_MAX_SECONDS,
  SPEECH_ITEM_MIN_COST_MICRO_USD,
  SPEECH_ITEM_MIN_SECONDS,
  SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD,
} from '../constants/media-speech.constants';
import { SpeechRefusal } from '../enums/speech-refusal.enum';
import type { PlanLimit } from '../../governance/types/research-governance.types';
import type {
  SpeechDecision,
  SpeechDecisionInput,
  SpeechPlanFacts,
} from '../types/media-speech.types';

/** A plan nothing is known about: no transcription (fail closed). */
export function unreadablePlan(): SpeechPlanFacts {
  return { readable: false, isAdmin: false, monthlyMediaMinutes: 0, monthlyBudgetMicroUsd: null };
}

/** What the admin's plan row allows the user whose entitlements these are. */
export function speechPlanOf(
  entitlements: { isAdmin?: boolean; plan?: { slug?: string | null } | null },
  plans: readonly PlanLimit[],
): SpeechPlanFacts {
  const slug = entitlements.plan?.slug ?? null;
  const limit = plans.find((plan) => plan.planSlug === slug);
  return {
    readable: true,
    isAdmin: entitlements.isAdmin === true,
    monthlyMediaMinutes: limit?.monthlyMediaMinutes ?? 0,
    monthlyBudgetMicroUsd: limit?.monthlyBudgetMicroUsd ?? null,
  };
}

const refused = (reason: SpeechRefusal): SpeechDecision => ({ allowed: false, reason });

/** Seconds the plan still allows. An admin has no monthly allowance bound. */
function secondsLeft({ plan, usage }: SpeechDecisionInput): number {
  return plan.isAdmin
    ? SPEECH_ITEM_MAX_SECONDS
    : plan.monthlyMediaMinutes * 60 - usage.userMonthSeconds;
}

function overMoneyBudget({ plan, usage }: SpeechDecisionInput, cost: number): boolean {
  return (
    !plan.isAdmin &&
    plan.monthlyBudgetMicroUsd !== null &&
    usage.userMonthSpentMicroUsd + usage.userHeldMicroUsd + cost > plan.monthlyBudgetMicroUsd
  );
}

/**
 * Whether the PLATFORM pays for one recording, and within what bounds. Fails closed: a plan that
 * cannot be read, or a plan with no minutes, gets nothing.
 */
export function decideSpeech(input: SpeechDecisionInput): SpeechDecision {
  const { plan, usage } = input;
  if (!input.enabled) {
    return refused(SpeechRefusal.SWITCHED_OFF);
  }
  if (!plan.readable) {
    return refused(SpeechRefusal.PLAN_UNREADABLE);
  }
  if (!plan.isAdmin && plan.monthlyMediaMinutes <= 0) {
    return refused(SpeechRefusal.NOT_IN_PLAN);
  }
  const left = secondsLeft(input);
  if (left < SPEECH_ITEM_MIN_SECONDS) {
    return refused(SpeechRefusal.MONTH_USED);
  }
  const dayLeft = SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD - usage.platformDayMicroUsd;
  if (dayLeft < SPEECH_ITEM_MIN_COST_MICRO_USD) {
    return refused(SpeechRefusal.PLATFORM_BUDGET);
  }
  const maxCostMicroUsd = Math.min(SPEECH_ITEM_MAX_COST_MICRO_USD, dayLeft);
  return overMoneyBudget(input, maxCostMicroUsd)
    ? refused(SpeechRefusal.MONEY_BUDGET)
    : { allowed: true, seconds: Math.min(SPEECH_ITEM_MAX_SECONDS, left), maxCostMicroUsd };
}
