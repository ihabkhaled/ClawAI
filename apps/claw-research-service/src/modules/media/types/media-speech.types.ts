import type { ExecuteResearchDto } from '../../research/dto/execute-research.dto';
import type { EvidenceItem } from '../../research/types/evidence-bundle.types';
import type { TranscriptSegment } from '../../research/types/media-frontier.types';
import type { SpeechRefusal } from '../enums/speech-refusal.enum';
import type { TranscribeMediaOutcome } from '../enums/transcribe-media-outcome.enum';

export type SelectUserMediaInput = {
  /** The addresses the CALLER says the user typed (chat fills it from the user's own message). */
  userMediaUrls: readonly string[] | undefined;
  /** The addresses research-service itself reads in the request text. */
  writtenUrls: readonly string[];
  /** Read earlier in this turn. */
  excludes: (url: string) => boolean;
};

export type UserMediaSelection = {
  /** The one recording to transcribe, or null. */
  target: string | null;
  /** The written addresses that stay with the normal page reader. */
  pageUrls: string[];
  /** Further user media links this run does not transcribe. */
  skipped: number;
};

export type SpeechPlanFacts = {
  /** False when auth-service could not say. */
  readable: boolean;
  isAdmin: boolean;
  monthlyMediaMinutes: number;
  monthlyBudgetMicroUsd: number | null;
};

export type SpeechUsage = {
  /** Seconds this user used or holds this UTC month. */
  userMonthSeconds: number;
  /** What every user's research speech to text spent or holds this UTC day. */
  platformDayMicroUsd: number;
  /** The research ledger's estimate for this user this UTC month. */
  userMonthSpentMicroUsd: number;
  /** Money this user's running research holds. */
  userHeldMicroUsd: number;
};

export type SpeechDecisionInput = {
  enabled: boolean;
  plan: SpeechPlanFacts;
  usage: SpeechUsage;
};

export type SpeechDecision =
  | { allowed: true; seconds: number; maxCostMicroUsd: number }
  | { allowed: false; reason: SpeechRefusal };

/** What a granted recording holds while it runs. */
export type SpeechReserved = { id: string; seconds: number; maxCostMicroUsd: number };

export type SpeechReservation =
  ({ allowed: true } & SpeechReserved) | { allowed: false; reason: SpeechRefusal };

export type SpeechSettlement = {
  billedSeconds: number;
  costMicroUsd: number;
  /** False when the cost is the held ceiling because nothing measured it. */
  costKnown: boolean;
  result: string;
  provider: string | null;
  model: string | null;
};

export type SpeechUsageWindow = {
  userId: string;
  monthStart: Date;
  dayStart: Date;
  /** Holds of jobs started before this no longer count. */
  heldSince: Date;
};

export type SpeechOpenInput = {
  userId: string;
  runId: string;
  window: SpeechUsageWindow;
  startedAt: Date;
};

export type MediaDownloadResult =
  | { ok: true; bytes: Buffer; mimeType: string; fileName: string }
  | { ok: false; reason: SpeechRefusal };

export type MediaTranscriptionRequest = {
  requestId: string;
  fileName: string;
  mimeType: string;
  bytes: Buffer;
  maxSeconds: number;
  maxCostMicroUsd: number;
};

export type MediaTranscriptionAnswer = {
  outcome: TranscribeMediaOutcome;
  /** file-service's refusal or failure code. */
  reason: string | null;
  segments: TranscriptSegment[];
  language: string | null;
  provider: string | null;
  model: string | null;
  durationSeconds: number;
  costMicroUsd: number;
  costKnown: boolean;
};

export type SpeechRunInput = {
  userId: string;
  runId: string;
  dto: ExecuteResearchDto;
  writtenUrls: readonly string[];
  excludes: (url: string) => boolean;
  /** The run's own work deadline (a search run must answer by it). */
  workDeadlineAt: number;
};

export type SpeechRunResult = {
  item: EvidenceItem | null;
  warnings: string[];
  toolsUsed: string[];
};

/** What one run holds: the addresses left for the page reader, and the transcript when it is time. */
export type SpeechRun = {
  /** True when a linked recording was taken from the page reader. */
  claimed: boolean;
  pageUrls: string[];
  collect: () => Promise<SpeechRunResult>;
};

/** What one recording ended as; the shape that is cached and shared between waiting runs. */
export type SpeechJobResult = { item: EvidenceItem; note: string } | { item: null; note: string };

export type SpeechJobInput = {
  userId: string;
  runId: string;
  url: string;
};
