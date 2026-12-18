import { DEEP_RESEARCH_STAGE_KEYS } from '../constants/deep-research.constants';
import type { DeepResearchNarration } from '../types/deep-research.types';

/**
 * What a job is doing now, as an interface message key and its numbers (plan S09). Words for the person are the
 * interface's, in their language, from the key; nothing a model wrote ever reaches here. A stage with no key (done,
 * or one this service does not know) says nothing rather than guessing.
 */
export function narrationOf(
  stage: string | null | undefined,
  counters?: { done: number; total: number },
): DeepResearchNarration | null {
  const key =
    stage === null || stage === undefined ? undefined : DEEP_RESEARCH_STAGE_KEYS.get(stage);
  return key === undefined
    ? null
    : { key, ...(counters === undefined ? {} : { params: counters }) };
}

/** The metadata part that carries the narration: nothing when the stage has no words. */
export function narrationPart(
  stage: string | null | undefined,
  counters?: { done: number; total: number },
): { narration?: DeepResearchNarration } {
  const narration = narrationOf(stage, counters);
  return narration === null ? {} : { narration };
}
