import type {
  DeepResearchSectionPlan,
  DeepResearchWrittenPart,
  PackedPlan,
} from '../types/deep-research.types';
import type { DeepResearchEvidence } from '@claw/shared-types';
import type { WriterModel } from '../types/deep-research-writer.types';
import { planSections } from './deep-research-evidence.utility';

/**
 * What is left to write after some sections are finished: every source the finished sections did not read, under its
 * sub-question. A sub-question whose sources were all read in a finished section is done and is not planned again; one
 * that is only partly read continues under its own title. Nothing the finished sections used is read again, and no
 * source of the rest is dropped.
 */
export function remainingSectionPlans(
  evidence: DeepResearchEvidence,
  finishedPlans: readonly PackedPlan[],
  continuedSuffix: string,
): DeepResearchSectionPlan[] {
  const read = new Set(finishedPlans.flatMap((plan) => plan.packed.included));
  const started = new Set(finishedPlans.map((plan) => plan.question));
  const remaining: DeepResearchSectionPlan[] = [];
  for (const plan of planSections(evidence)) {
    const sources = plan.sources.filter((source) => !read.has(source.index));
    const wasStarted = started.has(plan.question);
    if (wasStarted && sources.length === 0) {
      continue;
    }
    remaining.push({
      ...plan,
      title: wasStarted ? `${plan.title}${continuedSuffix}` : plan.title,
      sources,
    });
  }
  return remaining;
}

/** The outline and a short context of the finished sections, so the continuing writer keeps style and citations. */
export function continuationNote(
  plans: readonly PackedPlan[],
  finished: readonly DeepResearchWrittenPart[],
  excerptChars: number,
): string {
  const outline = plans.map((plan, index) => `${String(index + 1)}. ${plan.title}`).join('\n');
  const written = finished
    .map((part) => `### ${part.title}\n${part.markdown.slice(0, excerptChars)}`)
    .join('\n\n');
  return [
    'You are continuing a report that another writer began. Keep its style, its language and its citation format.',
    'Do not repeat what is already written. Cite sources only by the numbers shown in your own source list.',
    `Outline of the whole report:\n${outline}`,
    `Sections already written (shortened, for context only):\n${written}`,
  ].join('\n');
}

/** The metadata fields that name the first writer when a fallback model finished the report. */
export function firstModelOf(model: WriterModel): { firstProvider?: string; firstModel?: string } {
  return model.first === undefined
    ? {}
    : { firstProvider: model.first.provider, firstModel: model.first.model };
}
