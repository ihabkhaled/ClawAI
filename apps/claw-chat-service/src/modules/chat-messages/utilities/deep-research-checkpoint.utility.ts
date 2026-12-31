import { DEEP_RESEARCH_CHECKPOINT_SCHEMA } from '../constants/deep-research-checkpoint.constants';
import type { WriterCheckpoint } from '../types/deep-research-writer.types';

/** What is stored: the finished sections and which sources each read. The evidence text is not kept. */
export function checkpointText(checkpoint: WriterCheckpoint): string {
  const { parts } = checkpoint;
  return JSON.stringify({
    parts,
    plans: checkpoint.plans.slice(0, parts.length).map((plan) => ({
      title: plan.title,
      question: plan.question,
      packed: { included: plan.packed.included, leftOut: plan.packed.leftOut },
    })),
  });
}

/** The stored sections, or null when there are none or the entry is unreadable (the report is then written anew). */
export function readCheckpoint(stored: string | null): WriterCheckpoint | null {
  if (stored === null) {
    return null;
  }
  try {
    const parsed = DEEP_RESEARCH_CHECKPOINT_SCHEMA.safeParse(JSON.parse(stored));
    if (!parsed.success || parsed.data.plans.length < parsed.data.parts.length) {
      return null;
    }
    return {
      parts: parsed.data.parts,
      plans: parsed.data.plans.map((plan) => ({
        ...plan,
        packed: { ...plan.packed, fenced: '' },
      })),
    };
  } catch {
    return null;
  }
}
