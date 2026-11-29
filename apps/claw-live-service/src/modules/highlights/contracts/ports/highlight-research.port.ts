import type {
  HighlightResearchNoteInput,
  HighlightResearchQuery,
} from '../types/highlight-research.types';

/** Web search for the topic brief. Provided by research under HIGHLIGHT_RESEARCH_PORT. */
export type ResearchPort = {
  /** Returns notes with links and markup stripped. Failure is an empty list, never a throw. */
  search(query: HighlightResearchQuery): Promise<HighlightResearchNoteInput[]>;
};
