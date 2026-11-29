import { HIGHLIGHT_BRIEF_MAX_BYTES } from '../../contracts/constants/highlight-schema.constants';
import {
  type HighlightResearchBrief,
  highlightResearchBriefSchema,
} from '../../contracts/schemas/highlight-research-brief.schema';
import {
  HIGHLIGHT_BRIEF_LOW_CONFIDENCE,
  HIGHLIGHT_BRIEF_MAX_SOURCES,
} from '../constants/highlight-research.constants';
import type {
  HighlightBriefSource,
  HighlightGroundedBrief,
  HighlightIdentifyResult,
  HighlightStoredNote,
} from '../types/highlight-research-stage.types';

/** The stored notes as numbered sources: one per site and title, no address. */
export function highlightBriefSources(
  notes: readonly HighlightStoredNote[],
): HighlightBriefSource[] {
  const unique = new Map<string, HighlightStoredNote>();
  for (const note of notes) {
    const key = `${note.host}\n${note.title}`.toLowerCase();
    if (!unique.has(key)) unique.set(key, note);
  }
  return [...unique.values()].slice(0, HIGHLIGHT_BRIEF_MAX_SOURCES).map((note, index) => ({
    ref: `S${String(index + 1)}`,
    host: note.host,
    text: `${note.title}. ${note.snippet}`,
  }));
}

export function emptyHighlightEntries(): HighlightGroundedBrief {
  return { glossary: [], entities: [], rules: [], greatPlays: [], facts: [], droppedEntries: 0 };
}

function briefStatus(
  identify: HighlightIdentifyResult,
  searched: boolean,
  partial: boolean,
): HighlightResearchBrief['status'] {
  if (!searched) return partial ? 'PARTIAL' : 'SKIPPED';
  if (identify.confidence < HIGHLIGHT_BRIEF_LOW_CONFIDENCE) return 'LOW_CONFIDENCE';
  return partial ? 'PARTIAL' : 'READY';
}

function byteLength(brief: HighlightResearchBrief): number {
  return Buffer.byteLength(JSON.stringify(brief), 'utf8');
}

/** Drops the last entry of the longest list until the stored JSON fits the byte limit. */
function trimToBytes(brief: HighlightResearchBrief): HighlightResearchBrief {
  const lists: unknown[][] = [
    brief.facts,
    brief.entities,
    brief.glossary,
    brief.greatPlays,
    brief.rules,
  ];
  while (byteLength(brief) > HIGHLIGHT_BRIEF_MAX_BYTES) {
    const longest = lists.reduce((best, list) => (list.length > best.length ? list : best));
    if (longest.length === 0) break;
    longest.pop();
    brief.droppedEntries += 1;
  }
  return brief;
}

/**
 * The brief as it is stored, trimmed to fit and checked with the contract schema. Throws when the
 * result does not pass it: that is a bug here, never something to store.
 */
export function assembleHighlightBrief(input: {
  identify: HighlightIdentifyResult;
  grounded: HighlightGroundedBrief;
  /** False when there was no web source to write from. */
  searched: boolean;
  partial: boolean;
}): HighlightResearchBrief {
  const { identify, grounded } = input;
  return highlightResearchBriefSchema.parse(
    trimToBytes({
      revision: 1,
      status: briefStatus(identify, input.searched, input.partial),
      category: identify.category,
      topic: identify.topic,
      sourceLanguage: identify.sourceLanguage,
      eventLanguage: identify.eventLanguage,
      confidence: identify.confidence,
      glossary: [...grounded.glossary],
      entities: [...grounded.entities],
      rules: [...grounded.rules],
      greatPlays: [...grounded.greatPlays],
      facts: [...grounded.facts],
      droppedEntries: grounded.droppedEntries,
    }),
  );
}
