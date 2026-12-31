import type {
  DeepResearchEvidence,
  DeepResearchEvidenceSource,
  DeepResearchOwnershipLabel,
} from '@claw/shared-types';

import {
  DEEP_RESEARCH_CHARS_PER_TOKEN,
  DEEP_RESEARCH_PROMPT_OVERHEAD_TOKENS,
} from '../constants/deep-research.constants';
import type {
  DeepResearchSectionPlan,
  PackedPlan,
  PackedSection,
} from '../types/deep-research.types';
import { fenceWebSource } from './untrusted-fence.utility';

/** Tokens a text takes, rounded up; the estimator the rest of chat uses (`ceil(len/4)`). */
export function deepResearchTokens(text: string): number {
  return Math.ceil(text.length / DEEP_RESEARCH_CHARS_PER_TOKEN);
}

/** The source as the writer sees it: numbered, labelled, fenced as hostile web text. */
function citationsOf(numbers: readonly number[]): string {
  return numbers.map((index) => `[${String(index)}]`).join(' ');
}

export function fenceEvidenceSource(
  source: DeepResearchEvidenceSource,
  maxTextChars: number,
): string {
  const details = [
    `Host: ${source.host}`,
    `Read: ${source.readRoute}`,
    `Type: ${source.sourceType}`,
    `Ownership: ${ownershipText(source.ownershipLabel)}`,
    ...(source.sameOriginAs === undefined
      ? []
      : [`Same origin as [${String(source.sameOriginAs)}]: one origin, not a second witness`]),
    ...(source.primary === true ? ['Primary source: an official or academic record'] : []),
    ...(source.corroboratedBy === undefined
      ? []
      : [`Also stated by other sites: ${citationsOf(source.corroboratedBy)}`]),
    ...(source.differsFrom === undefined
      ? []
      : [`Gives different figures than: ${citationsOf(source.differsFrom)}; say who says what`]),
    ...(source.publishedAt === null ? [] : [`Published: ${source.publishedAt}`]),
    ...(source.language === null ? [] : [`Language: ${source.language}`]),
  ];
  const text = [source.note, source.excerpt]
    .filter((part): part is string => part !== null && part.trim().length > 0)
    .join('\n');
  return fenceWebSource({
    n: source.index,
    url: source.url,
    title: source.title,
    text,
    details,
    maxTextChars,
  });
}

/** `UNKNOWN` is never shown as a claim about the outlet. */
export function ownershipText(label: DeepResearchOwnershipLabel): string {
  switch (label) {
    case 'STATE':
      return 'state-run';
    case 'MAINSTREAM':
      return 'mainstream';
    case 'INDEPENDENT':
      return 'independent';
    default:
      return 'not labelled';
  }
}

/**
 * Splits the sources between the sub-questions: a source goes to the question it answers best (round robin by
 * rank when the evidence carries no link), and every source reaches at least one section. Sources are never dropped
 * here; `packSection` decides what fits a model's window and says what it left out.
 */
export function planSections(evidence: DeepResearchEvidence): DeepResearchSectionPlan[] {
  const questions = evidence.subQuestions.length > 0 ? evidence.subQuestions : [evidence.topic];
  const plans: DeepResearchSectionPlan[] = questions.map((question) => ({
    title: question,
    question,
    sources: [],
  }));
  for (const [position, source] of evidence.sources.entries()) {
    plans[position % plans.length]?.sources.push(source);
  }
  // A sub-question with no source still gets a section: it says plainly that nothing was found.
  return plans;
}

/**
 * Fills one section's evidence budget with whole sources. A source that does not fit is left out and listed, never
 * cut mid-fence and never dropped without a trace: the section is told which numbers it did not read.
 */
export function packSection(
  sources: readonly DeepResearchEvidenceSource[],
  budgetTokens: number,
  maxSources: number,
  excerptChars: number,
): PackedSection {
  const parts: string[] = [];
  const included: number[] = [];
  const leftOut: number[] = [];
  let used = 0;
  for (const source of sources) {
    const fenced = fenceEvidenceSource(source, excerptChars);
    const cost = deepResearchTokens(fenced) + 1;
    if (included.length >= maxSources || used + cost > budgetTokens) {
      leftOut.push(source.index);
      continue;
    }
    parts.push(fenced);
    included.push(source.index);
    used += cost;
  }
  return { fenced: parts.join('\n'), included, leftOut };
}

/** Tokens the evidence of one section may fill, from the model's window and the setting's percentage. */
export function evidenceBudgetTokens(
  contextWindowTokens: number,
  outputTokens: number,
  windowPercent: number,
): number {
  const share = Math.floor((contextWindowTokens * windowPercent) / 100);
  const room = contextWindowTokens - outputTokens - DEEP_RESEARCH_PROMPT_OVERHEAD_TOKENS;
  return Math.max(0, Math.min(share, room));
}

/**
 * Every source reaches a section. A section whose sources do not fit the window is continued as a further section
 * with the sources that were left out ("... (continued)"), so nothing is cut silently. One source bigger than the
 * whole budget gets its text shortened to fit; its fence then ends with the `[truncated]` marker the reader sees.
 */
export function packPlans(
  plans: readonly DeepResearchSectionPlan[],
  budgetTokens: number,
  maxSources: number,
  excerptChars: number,
  continuedSuffix: string,
): PackedPlan[] {
  const packedPlans: PackedPlan[] = [];
  for (const plan of plans) {
    let pending = [...plan.sources];
    let title = plan.title;
    do {
      let packed = packSection(pending, budgetTokens, maxSources, excerptChars);
      if (packed.included.length === 0 && pending.length > 0) {
        const first = pending[0];
        const room = Math.max(200, (budgetTokens - 200) * DEEP_RESEARCH_CHARS_PER_TOKEN);
        packed =
          first === undefined
            ? packed
            : {
                fenced: fenceEvidenceSource(first, room),
                included: [first.index],
                leftOut: pending.slice(1).map((source) => source.index),
              };
      }
      packedPlans.push({ title, question: plan.question, packed });
      const left = new Set(packed.leftOut);
      pending = pending.filter((source) => left.has(source.index));
      title = `${plan.title}${continuedSuffix}`;
    } while (pending.length > 0);
  }
  return packedPlans;
}
