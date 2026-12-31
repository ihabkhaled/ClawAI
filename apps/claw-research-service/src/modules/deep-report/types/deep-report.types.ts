import type {
  ClaimModelChoice,
  ClaimModelConnection,
} from '../../validation/types/claim-model.types';
import type { ReportTranslationClaim } from '../enums/report-translation-claim.enum';
import type { ReportTranslationStatus } from '../enums/report-translation-status.enum';

/** The finished job a translation is made from. */
export type ReportTranslationJob = {
  id: string;
  userId: string;
  reportRevision: number;
  reportMarkdown: string;
};

export type ReportRevisionSummary = { revision: number; createdAt: Date };

export type ReportView = {
  /** The current version; 0 = the report as written. */
  revision: number;
  markdown: string;
  versions: ReportRevisionSummary[];
  translationEnabled: boolean;
};

export type ReportVersionView = { revision: number; markdown: string };

export type ReportTranslationStatusName = 'NONE' | 'PENDING' | 'READY' | 'FAILED';

export type ReportTranslationView = {
  locale: string;
  revision: number;
  status: ReportTranslationStatus;
  markdown: string | null;
};

export type ReportSaveInput = {
  jobId: string;
  userId: string;
  baseRevision: number;
  markdown: string;
};

export type ReportTranslationClaimInput = {
  jobId: string;
  /** The owner of the job. */
  userId: string;
  /** Who asks: the owner, or a signed-in reader of a shared link. Their day's limit is the one counted. */
  requesterId: string;
  revision: number;
  locale: string;
  heldMicroUsd: number;
  model: string;
  dailyCapMicroUsd: number;
  perUserPerDay: number;
  /** A PENDING row last touched before this was abandoned and may be taken over. */
  staleBefore: Date;
  now: Date;
};

export type ReportTranslationClaimResult = {
  claim: ReportTranslationClaim;
  translationId?: string;
  spendId?: string;
};

export type ReportTranslationFinish = {
  translationId: string;
  spendId: string;
  /** Null = the attempt failed; its cost is still booked. */
  markdown: string | null;
  costMicroUsd: number;
  now: Date;
};

export type ReportTranslationModel = {
  locale: string;
  choice: ClaimModelChoice;
};

export type ReportTranslationWork = ReportTranslationModel & { parts: string[] };

export type ReportTranslationPlan = ReportTranslationWork & {
  connection: ClaimModelConnection;
  timeoutMs: number;
};

export type ReportTranslationRun = ReportTranslationPlan & {
  translationId: string;
  spendId: string;
};
