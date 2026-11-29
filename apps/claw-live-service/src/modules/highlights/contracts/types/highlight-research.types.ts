import type { Locale } from '@claw/shared-types';

export type HighlightResearchQuery = {
  /** A sanitized query: no URL, email or long digit run. */
  query: string;
  userId: string;
  jobId: string;
  language: Locale | null;
  signal: AbortSignal;
};

/** One result, already stripped of links and markup (url is for display only). */
export type HighlightResearchNoteInput = {
  query: string;
  title: string;
  snippet: string;
  host: string;
  url: string | null;
};
