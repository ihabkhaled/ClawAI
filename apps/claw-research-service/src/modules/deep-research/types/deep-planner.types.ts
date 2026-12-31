import type { DeepPlanDateHint } from './deep-research-scope.types';
import type { DeepResearchSourceType } from '@claw/shared-types';

import type { ResearchJob, ResearchJobSource } from '../../../generated/prisma';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { DeepJobPlanState } from './deep-research.types';
import type {
  ClaimModelChoice,
  ClaimModelConnection,
  ClaimModelSpend,
} from '../../validation/types/claim-model.types';

/** The numbers of the planner, notes, gap and hand-over steps, read once per step from the settings registry. */
export type DeepPlannerLimits = {
  handoverEnabled: boolean;
  plannerEnabled: boolean;
  notesEnabled: boolean;
  maxSubQuestions: number;
  maxQueries: number;
  maxQueryChars: number;
  maxLanguages: number;
  maxCountries: number;
  maxReplyChars: number;
  planMaxOutputTokens: number;
  planCallTimeoutMs: number;
  catalogQueriesPerCountry: number;
  catalogQueriesMax: number;
  notesPagesStandard: number;
  notesPagesLarge: number;
  notesPagesPerCall: number;
  notesPageChars: number;
  notesNoteChars: number;
  notesMaxOutputTokens: number;
  notesCallTimeoutMs: number;
  notesStageSeconds: number;
  /** Seconds the notes step may run after the job used its time limit (registry). */
  notesTimeGraceSeconds: number;
  modelCallCapMicroUsd: number;
  gapMaxRounds: number;
  gapQueriesPerRound: number;
  /** How many of the gap rounds also ask the social vendor rows. */
  gapSocialRounds: number;
  gapMinNotes: number;
  minNewSitesPerRound: number;
  followUpSharePercent: number;
  copyOverlapPercent: number;
  windowMinutes: number;
  maxWindowMinutes: number;
  retryMinutes: number;
  publishMax: number;
  sweepSeconds: number;
  sweepBatch: number;
  evidenceMaxSources: number;
  evidenceExcerptChars: number;
  reportMaxChars: number;
  /** Percent of a job's own cap kept for writing its report (accepted limit only). */
  reportReservePercent: number;
  reportCallMinutes: number;
  reportBookingWaitMinutes: number;
  optionQueriesPerLanguage: number;
  optionQueriesPerRound: number;
};

/** Where a query of the plan came from. Only the first is model text, and every one is vetted by code. */
export type DeepPlanQueryOrigin = 'MODEL' | 'CODE' | 'CATALOG' | 'GAP';

export type DeepPlanQuery = {
  query: string;
  language: string | null;
  country: string | null;
  sourceType: DeepResearchSourceType | null;
  /** Index into `subQuestions`; null = the whole topic. */
  subQuestion: number | null;
  origin: DeepPlanQueryOrigin;
};

/** A catalogue outlet the plan names for an involved country, for site searches and later feed reads. */
export type DeepPlanCatalogSite = {
  domain: string;
  country: string | null;
  feedUrl: string | null;
  ownershipLabel: string;
};

/** What chat-service was told and when, kept so a crash between the save and the publish loses nothing. */
export type DeepPlanHandover = {
  requestedAt: string;
  publishAttempts: number;
  lastPublishAttemptAt: string | null;
  publishedAt: string | null;
  /** When the report writer last said it was working; absent until it does, and on a job of an older image. */
  lastProgressAt?: string | null;
  /** When the writer of a paying job was asked for what it has: from then on no new model call is granted. */
  lastCallAt?: string | null;
};

/** The numbers the sweep of waiting jobs uses. */
export type DeepHandoverLimits = Pick<
  DeepPlannerLimits,
  'windowMinutes' | 'maxWindowMinutes' | 'retryMinutes' | 'publishMax'
>;

/** The job's `researchPlan` column: what the planner decided and where the later steps stand. */
export type DeepRoundRecord = { sites: number; conflicts: number; weak: number };

export type DeepResearchPlanDocument = {
  version: 1;
  /** MODEL when the planner answer passed the vetting, CODE when the job runs on its own queries. */
  source: 'MODEL' | 'CODE';
  /** BCP 47 language of the report. */
  language: string;
  subQuestions: string[];
  /** The queries the search step takes (job.researchPlan.queries is the seam dr-discovery reads). */
  queries: DeepPlanQuery[];
  /** Vetted queries held back for the gap rounds; search never reads them. */
  reserve: DeepPlanQuery[];
  languages: string[];
  countries: string[];
  /** What the planner inferred about time; absent on an older plan or a code plan. */
  dateHint?: DeepPlanDateHint;
  catalogSites: DeepPlanCatalogSite[];
  /** How many queries the plan handed to search (`queries.length` when the plan was saved). */
  scheduled: number;
  gapRounds: number;
  /** What the job held when each follow-up round started. */
  rounds?: DeepRoundRecord[];
  handover: DeepPlanHandover | null;
};

export type DeepPlanDraft = Omit<
  DeepResearchPlanDocument,
  'catalogSites' | 'scheduled' | 'gapRounds' | 'handover' | 'reserve'
>;

/** An admin-picked model with its prices and key, found once per step. */
export type DeepModelSession = {
  choice: ClaimModelChoice;
  connection: ClaimModelConnection;
  ledgerKey: string;
};

export type DeepModelCallInput = {
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs: number;
  /** The price line that pays; absent = the job itself. */
  lineKey?: string;
};

export type DeepModelCallResult = {
  /** Null when the model gave nothing readable. */
  content: string | null;
  spend: ClaimModelSpend;
};

/** A fetched page waiting for its note. `snippet` is untrusted page text. */
export type DeepNotePage = Pick<
  ResearchJobSource,
  'id' | 'url' | 'host' | 'title' | 'snippet' | 'score' | 'language'
>;

export type DeepNoteResult = { id: string; note: string };

export type DeepNotesOutcome = {
  /** The notes step ran out of time, money or lease; nothing is lost. */
  lost: boolean;
  written: number;
};

export type DeepEvidenceSources = {
  job: ResearchJob;
  sources: ResearchJobSource[];
};

export type DeepPlanSave = {
  jobId: string;
  leaseToken: string;
  document: DeepResearchPlanDocument;
  planState?: DeepJobPlanState;
  columns?: { language: string; languages: string[]; countries: string[] };
  stage: string;
};

export type DeepHandOver = {
  job: ResearchJob;
  leaseToken: string;
  stopReason: string;
  bundle: EvidenceBundle;
  document: DeepResearchPlanDocument;
  /** The citation numbers, fixed in code: source id to number. */
  numbers: ReadonlyMap<string, number>;
  now: Date;
};

export type DeepReportSave = {
  id: string;
  markdown: string;
  provider: string | null;
  model: string | null;
  wordCount: number;
  partial: boolean;
  now: Date;
};
