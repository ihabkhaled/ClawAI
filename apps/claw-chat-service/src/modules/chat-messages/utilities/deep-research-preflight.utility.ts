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
