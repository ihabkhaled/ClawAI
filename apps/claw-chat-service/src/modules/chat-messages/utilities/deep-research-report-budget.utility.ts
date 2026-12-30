import {
  CHARS_PER_TOKEN_ESTIMATE,
  DEEP_RESEARCH_BUDGET_EVIDENCE_SHARES,
  DEEP_RESEARCH_CLOSING_CALLS,
  DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS,
  DEEP_RESEARCH_REREAD_FACTOR,
} from '../constants/deep-research.constants';
import {
  LAST_ASCII_CODE,
  TOKENS_PER_PRICE_UNIT,
} from '../constants/deep-research-report-funding.constants';
import type { PackedPlan } from '../types/deep-research.types';
import type { ReportBudget, ReportBudgetInput } from '../types/deep-research-report-funding.types';

/**
 * The tokens a prompt comes to, estimated high because the money for the call is held on it: a token per three
 * characters of Latin text, and one per character of any other script.
 */
export function promptTokenCeiling(text: string): number {
  let other = 0;
  for (let index = 0; index < text.length; index += 1) {
    other += text.charCodeAt(index) > LAST_ASCII_CODE ? 1 : 0;
  }
  return Math.ceil((text.length - other) / CHARS_PER_TOKEN_ESTIMATE) + other;
}

/** The output every call can have when these sections and the closing parts share the money left. */
function outputPerCall(input: ReportBudgetInput, sections: number, promptTokens: number): number {
  if (input.reserveMicroUsd === null) {
    return input.maxOutputTokens;
  }
  const { inputPerMillionMicroUsd: inRate, outputPerMillionMicroUsd: outRate } = input.rate;
  const calls = sections + DEEP_RESEARCH_CLOSING_CALLS;
  const prompts = promptTokens + DEEP_RESEARCH_CLOSING_CALLS * input.closingPromptTokens;
  // What a call reads and what it writes are each rounded up to a whole micro-USD.
  const left = (input.reserveMicroUsd - 2 * calls) * TOKENS_PER_PRICE_UNIT - prompts * inRate;
  if (left <= 0) {
    return 0;
  }
  // Every closing part reads every section, so a longer section also costs more to read back.
  const readBack = DEEP_RESEARCH_CLOSING_CALLS * sections * DEEP_RESEARCH_REREAD_FACTOR;
  const perToken = calls * outRate + readBack * inRate;
  return perToken === 0
    ? input.maxOutputTokens
    : Math.min(input.maxOutputTokens, Math.floor(left / perToken));
}

/** The first section of each sub-question: the further passes over its other sources are dropped. */
function firstPasses(plans: readonly PackedPlan[]): PackedPlan[] {
  const seen = new Set<string>();
  return plans.filter((plan) => {
    const first = !seen.has(plan.question);
    seen.add(plan.question);
    return first;
  });
}

function questionsOf(plans: readonly PackedPlan[]): number {
  return new Set(plans.map((plan) => plan.question)).size;
}

function sourcesOf(plans: readonly PackedPlan[]): number {
  return plans.reduce((sum, plan) => sum + plan.packed.included.length, 0);
}

/** True when `plan` is the better report: more sub-questions answered, then more text. */
export function isBetterBudget(plan: ReportBudget, than: ReportBudget | null): boolean {
  return (
    than === null ||
    plan.questions > than.questions ||
    (plan.questions === than.questions && plan.size > than.size)
  );
}

/** The most of these sections, from the first on, that leave each call a useful length. */
function longestThatFits(
  input: ReportBudgetInput,
  all: readonly PackedPlan[],
): { plans: PackedPlan[]; outputTokens: number } | null {
  const tokens = all.map((plan) => input.sectionPromptTokens(plan));
  let promptTokens = tokens.reduce((sum, count) => sum + count, 0);
  for (let count = all.length; count >= Math.min(1, all.length); count -= 1) {
    const outputTokens = outputPerCall(input, count, promptTokens);
    if (outputTokens >= DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS) {
      return { plans: all.slice(0, count), outputTokens };
    }
    promptTokens -= tokens[count - 1] ?? 0;
  }
  return null;
}

/**
 * The best report the money left covers with one model. When it does not cover everything, sections get shorter,
 * then each reads fewer sources, and only then are sub-questions left out. Null when not one short section fits.
 */
export function reportBudgetOf(input: ReportBudgetInput): ReportBudget | null {
  const all = input.sectionsFor(1);
  const candidates = [
    all,
    ...DEEP_RESEARCH_BUDGET_EVIDENCE_SHARES.map((share) => firstPasses(input.sectionsFor(share))),
  ];
  let best: ReportBudget | null = null;
  for (const [position, sections] of candidates.entries()) {
    const fit = longestThatFits(input, sections);
    if (fit === null) {
      continue;
    }
    const { plans, outputTokens } = fit;
    const needed = input.neededOutputFor(plans.length);
    const questions = questionsOf(plans);
    const budget: ReportBudget = {
      plans,
      outputTokens,
      leftOut: questionsOf(all) - questions,
      unreadSources: sourcesOf(all) - sourcesOf(plans),
      full: position === 0 && plans.length === all.length && outputTokens >= needed,
      questions,
      size: plans.length * Math.min(outputTokens, needed),
    };
    if (budget.full) {
      return budget;
    }
    best = isBetterBudget(budget, best) ? budget : best;
  }
  return best;
}
