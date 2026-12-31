import type { DeepResearchDateScope, DeepResearchLanguageScope } from '@claw/shared-types';

/** What the person chose for this job; stored in its plan state. Absent = automatic on both. */
export type DeepResearchScope = {
  languageScope?: DeepResearchLanguageScope;
  /** Only with CHOSEN. */
  languages?: string[];
  dateScope?: DeepResearchDateScope;
  /** YYYY-MM-DD, only with CUSTOM. */
  dateFrom?: string;
  dateTo?: string;
};

/** How recent the planner says the sources should be. */
export type DeepPlanRecency = 'day' | 'week' | 'month' | 'year' | 'all';

/** What the planner inferred about time: the event's own date is not a publication date. */
export type DeepPlanDateHint = { recency: DeepPlanRecency; eventDate: string | null };

/** The publication window asked for, YYYY-MM-DD. `strict`: the person set it, so dated hits outside are dropped. */
export type DeepDateWindow = { from: string | null; to: string | null; strict: boolean };
