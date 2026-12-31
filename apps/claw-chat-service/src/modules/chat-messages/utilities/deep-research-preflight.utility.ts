import {
  DEEP_RESEARCH_PROMPT_OVERHEAD_TOKENS,
  DEEP_RESEARCH_TOKENS_PER_WORD,
} from '../constants/deep-research.constants';
import { DeepResearchModelWarning } from '../enums/deep-research-state.enum';
import type { PreflightFacts, PreflightNumbers } from '../types/deep-research.types';
import { evidenceBudgetTokens } from './deep-research-evidence.utility';

/** Warnings the interface shows before a job starts. Unknown limits are a warning of their own, never a refusal. */
export function modelWarnings(
  facts: PreflightFacts,
  numbers: PreflightNumbers,
): DeepResearchModelWarning[] {
  const warnings: DeepResearchModelWarning[] = [];
  if (facts.contextWindowTokens === null && facts.maxOutputTokens === null) {
    warnings.push(DeepResearchModelWarning.UNKNOWN_LIMITS);
  }
  if (
    facts.contextWindowTokens !== null &&
    facts.contextWindowTokens < numbers.warnSmallContextTokens
  ) {
    warnings.push(DeepResearchModelWarning.SMALL_CONTEXT);
  }
  if (facts.maxOutputTokens !== null && facts.maxOutputTokens < numbers.warnSmallOutputTokens) {
    warnings.push(DeepResearchModelWarning.SMALL_OUTPUT);
  }
  // An unknown speed is never a warning: only a measured, slow one is.
  if (
    facts.tokensPerSecond !== undefined &&
    facts.tokensPerSecond !== null &&
    facts.tokensPerSecond < numbers.warnSlowTokensPerSecond
  ) {
    warnings.push(DeepResearchModelWarning.SLOW_STREAMING);
  }
  return warnings;
}

/**
 * A rough count of the tokens one full report takes: what the model writes, what it reads for each section (capped by
 * what its window holds) and what the closing parts read back. An estimate for the start check, never a bill.
 */
export function estimateReportTokens(facts: PreflightFacts, numbers: PreflightNumbers): number {
  const output = Math.ceil(numbers.reportWords * DEEP_RESEARCH_TOKENS_PER_WORD);
  const readPerSection =
    facts.contextWindowTokens === null
      ? numbers.evidenceTokensPerSection
      : Math.min(
          numbers.evidenceTokensPerSection,
          evidenceBudgetTokens(
            facts.contextWindowTokens,
            Math.min(
              numbers.sectionOutputTokens,
              facts.maxOutputTokens ?? numbers.sectionOutputTokens,
            ),
            numbers.windowPercent,
          ),
        );
  const sectionReads = numbers.sections * (readPerSection + DEEP_RESEARCH_PROMPT_OVERHEAD_TOKENS);
  // The disagreements, unverified and summary parts each read the written sections once.
  const closingReads = 3 * output;
  return output + sectionReads + closingReads;
}

/**
 * How many sections a report of `words` has, in proportion to the full length (N1): the full report keeps the
 * estimated count, a smaller one keeps fewer so it really costs fewer tokens, never fewer than two.
 */
export function sectionsForWords(
  estimatedSections: number,
  fullWords: number,
  words: number,
): number {
  return words >= fullWords
    ? estimatedSections
    : Math.max(2, Math.ceil((estimatedSections * words) / Math.max(1, fullWords)));
}

/** The words an answer of this many tokens has room for, with a tenth of it kept free. */
export function wordsIn(outputTokens: number): number {
  return Math.floor((outputTokens * 0.9) / DEEP_RESEARCH_TOKENS_PER_WORD);
}

/** The answer length that has room for these words: the other way round of `wordsIn`. */
export function tokensFor(words: number): number {
  return Math.ceil((words * DEEP_RESEARCH_TOKENS_PER_WORD) / 0.9);
}

/** The middle output speed of the samples, in tokens per second; null for none. A sample is tokens over wall time. */
export function medianTokensPerSecond(
  samples: ReadonlyArray<{ outputTokens: number; latencyMs: number }>,
): number | null {
  const speeds = samples
    .filter((sample) => sample.latencyMs > 0 && sample.outputTokens > 0)
    .map((sample) => sample.outputTokens / (sample.latencyMs / 1000))
    .sort((a, b) => a - b);
  if (speeds.length === 0) {
    return null;
  }
  const middle = Math.floor(speeds.length / 2);
  return speeds.length % 2 === 1
    ? (speeds.at(middle) ?? null)
    : ((speeds.at(middle - 1) ?? 0) + (speeds.at(middle) ?? 0)) / 2;
}
