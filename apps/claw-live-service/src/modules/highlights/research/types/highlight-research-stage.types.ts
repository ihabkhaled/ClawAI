import type { HighlightStage } from '@claw/shared-types';

import type { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import type { StageContext } from '../../contracts/types/highlight-stage.types';

export type HighlightResearchCategory = HighlightResearchBrief['category'];

export type HighlightPlannedQuery = {
  /** Already sanitized: safe to send to a search provider. */
  query: string;
  language: string | null;
};

/** What the identify unit stores: every string is cleaned. */
export type HighlightIdentifyResult = {
  category: HighlightResearchCategory;
  topic: string;
  /** 0..1. */
  confidence: number;
  sourceLanguage: string | null;
  eventLanguage: string | null;
  queries: HighlightPlannedQuery[];
};

/** One search result as a query unit stores it. */
export type HighlightStoredNote = {
  query: string;
  title: string;
  snippet: string;
  host: string;
  /** Display only: it never enters a prompt. */
  url: string | null;
};

/** One web source of the brief, as the model sees it: a number and text. No address. */
export type HighlightBriefSource = {
  ref: string;
  /** Used to count independent sources; never sent to a model. */
  host: string;
  text: string;
};

export type HighlightIdentifyMaterial = {
  title: string | null;
  userNote: string | null;
  platform: string;
  durationMs: number;
  categories: readonly string[];
  speechSample: string;
};

export type HighlightBriefInput = {
  identify: HighlightIdentifyResult;
  /** A search of this job failed or found nothing. */
  partial: boolean;
};

export type HighlightBriefEntries = Pick<
  HighlightResearchBrief,
  'glossary' | 'entities' | 'rules' | 'greatPlays' | 'facts'
>;

export type HighlightGroundedBrief = HighlightBriefEntries & { droppedEntries: number };

export type HighlightGroundedList<TEntry> = {
  entries: TEntry[];
  dropped: number;
};

export type HighlightCitationDraft = {
  sources: readonly string[];
  quote: string;
};

export type HighlightCitationResult = {
  /** The cited sources' text, in compare form. */
  citedText: string;
  /** Different sites among the sources that hold the quote. */
  hosts: number;
};

export type HighlightTimedText = {
  startMs: number;
  text: string;
};

/** The fields every RESEARCH platform call shares. */
export type HighlightResearchCall = {
  requestId: string;
  jobId: string;
  userId: string;
  stage: HighlightStage;
  images: [];
  chain: HighlightPlatformChain;
  policy: StageContext['policy'];
  signal: AbortSignal;
};
