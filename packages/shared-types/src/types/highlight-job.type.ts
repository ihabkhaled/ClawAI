import type { HighlightAspect } from '../enums/highlight-aspect.enum';
import type { HighlightCategory } from '../enums/highlight-category.enum';
import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightFailureSide } from '../enums/highlight-failure-side.enum';
import type { HighlightJobStatus } from '../enums/highlight-job-status.enum';
import type { HighlightPauseReason } from '../enums/highlight-pause-reason.enum';
import type { HighlightRefundStatus } from '../enums/highlight-refund-status.enum';
import type { HighlightSourceKind } from '../enums/highlight-source-kind.enum';
import type { HighlightStage } from '../enums/highlight-stage.enum';
import type { HighlightStageStatus } from '../enums/highlight-stage-status.enum';
import type { HighlightVisibility } from '../enums/highlight-visibility.enum';
import type { HighlightYoutubeAvailability } from '../enums/highlight-youtube-availability.enum';
import type { Locale } from '../enums/locale.enum';
import type { HighlightUploadView } from './highlight-upload.type';

// REST contract of `/api/v1/highlights`. Money is integer micro-USD, offsets are
// integer milliseconds and times are ISO-8601 strings.

/**
 * One named reason a stage of a failed job failed (ADR-305). Plain codes only: the client translates
 * `code` and uses `side` to say whose side it is. Never provider text, a prompt or a key.
 */
export type HighlightFailureReasonView = {
  stage: HighlightStage;
  code: HighlightErrorCode;
  side: HighlightFailureSide;
  /** How many units of the stage ended with this reason. */
  count: number;
};

/** One model the user picked. */
export type HighlightModelRef = {
  provider: string;
  model: string;
};

/** A pick as the job stored it. Position 0 leads and writes the copy. */
export type HighlightJobModelView = HighlightModelRef & {
  position: number;
  supportsVision: boolean;
  /**
   * ADR-255: set when the pick could not answer and was replaced. `provider` and `model` are then
   * the model that answers for it now, and this is the pick the user chose.
   */
  replacedFrom?: HighlightModelRef;
};

export type HighlightJobSettings = {
  /** Language of titles, descriptions, tags and explanations. */
  outputLanguage: Locale;
  aspect: HighlightAspect;
  clipCount: number;
  clipMinMs: number;
  clipMaxMs: number;
  categories: HighlightCategory[];
  /** Optional free text, at most 500 characters. Treated as untrusted data. */
  userNote?: string | null;
  /**
   * ADR-270: the owner's wish for the language, dialect, tone and style of titles, descriptions,
   * tags and translated captions, at most 500 characters. Never an instruction for anything else.
   * Absent from an older server.
   */
  styleInstructions?: string | null;
};

/**
 * Publishing choices. Download is always available; upload is optional. The three
 * declarations must all be answered before `autoUpload` can be true.
 */
export type HighlightPublishSettings = {
  visibility: HighlightVisibility;
  autoUpload: boolean;
  youtubeAccountId?: string | null;
  madeForKids?: boolean | null;
  paidPromotion?: boolean | null;
  syntheticMedia?: boolean | null;
  notifySubscribers?: boolean;
};

/** The rights attestation. `rightsVersion` is the one `GET /highlights/config` returns. */
export type HighlightRightsInput = {
  accepted: boolean;
  rightsVersion: string;
};

/** `POST /highlights/jobs/:id/rights` */
export type HighlightAttestRightsRequest = HighlightRightsInput;

/** `POST /highlights/sources/probe` */
export type HighlightProbeRequest = {
  /** At most 2048 characters. */
  url: string;
};

export type HighlightProbeResponse = {
  /** Signed, bound to the user, valid for 10 minutes. */
  probeToken: string;
  expiresAt: string;
  platform: string;
  watchUrl: string;
  title: string | null;
  durationMs: number;
  width: number | null;
  height: number | null;
  youtubeUpload: HighlightYoutubeAvailability;
};

/** `POST /highlights/estimates` */
export type HighlightEstimateRequest = {
  probeToken: string;
  settings: HighlightJobSettings;
  models: HighlightModelRef[];
};

/** Whether one pick may be used. No rate, token count or per-model price is shown. */
export type HighlightModelAdmissionView = HighlightModelRef & {
  supportsVision: boolean;
  refusal: HighlightErrorCode | null;
};

/**
 * `POST /highlights/models/eligibility`: which of these models the caller may pick, answered by the
 * same check the estimate and the create call run. At most 200 models a request.
 */
export type HighlightModelEligibilityRequest = {
  models: HighlightModelRef[];
};

export type HighlightModelEligibilityResponse = {
  models: HighlightModelAdmissionView[];
};

export type HighlightEstimateResponse = {
  lowMicroUsd: number;
  highMicroUsd: number;
  policyVersion: number;
  defaultApprovedMaxMicroUsd: number;
  maxApprovedMaxMicroUsd: number;
  sourceMinutes: number;
  renditionCount: number;
  models: HighlightModelAdmissionView[];
  /** ClawAI pays the judge and copy models (a Free job): they are in neither figure above. */
  modelsPaidByClawAi: boolean;
  /** Hours after the job finishes in which its results can be downloaded, then they are wiped. */
  resultRetentionHours: number;
  /**
   * About how many of the user's daily tokens the job's judge and copy calls may use at most
   * (ADR-257): a figure, never a price. Absent in an answer of an older server.
   */
  dailyTokensEstimate?: number;
};

/** `POST /highlights/jobs` (header `Idempotency-Key` required). */
export type HighlightCreateJobRequest = {
  probeToken: string;
  settings: HighlightJobSettings;
  /** 3 to 5 distinct picks. How many must see images is the policy's `minVisionModels` (0 by default). */
  models: HighlightModelRef[];
  publish: HighlightPublishSettings;
  rights?: HighlightRightsInput;
  /** Must be at least the estimate's high value. */
  approvedMaxMicroUsd: number;
  /** Echo of the estimate's policy version. */
  policyVersion: number;
};

/** `POST /highlights/jobs/:id/resume` */
export type HighlightResumeJobRequest = {
  approvedMaxMicroUsd: number;
  policyVersion: number;
};

export type HighlightStageView = {
  stage: HighlightStage;
  status: HighlightStageStatus;
  unitsTotal: number;
  unitsDone: number;
  errorCode: HighlightErrorCode | null;
  startedAt: string | null;
  finishedAt: string | null;
};

export type HighlightResearchNoteView = {
  query: string;
  /** Untrusted web text: render as plain text. */
  title: string;
  snippet: string;
  host: string;
  /** For a safe external link only. */
  url: string | null;
};

/** One row of `GET /highlights/jobs`. */
export type HighlightJobSummary = {
  id: string;
  status: HighlightJobStatus;
  currentStage: HighlightStage | null;
  progressPercent: number;
  title: string | null;
  /** `UPLOAD` for a video file the user uploaded (ADR-254). */
  platform: string;
  /** Empty for an upload: there is no page to watch it on. */
  watchUrl: string;
  /** Absent in an answer of an older server: read it as LINK. */
  sourceKind?: HighlightSourceKind;
  durationMs: number;
  aspect: HighlightAspect;
  clipCountRequested: number;
  clipCountReady: number;
  /**
   * What counts against the approved maximum. A call whose cost was not disclosed counts at its
   * reserved maximum, so this is NOT what the user paid and is never shown as spend.
   */
  chargedMicroUsd: number;
  approvedMaxMicroUsd: number;
  /**
   * What really left the user's wallet for this job, from auth's ledger. 0 = nothing. Null = it
   * cannot be read right now.
   */
  walletChargeMicroUsd: number | null;
  /** ClawAI pays the judge and copy models of this job (a Free job). */
  modelsPaidByClawAi: boolean;
  pauseReason: HighlightPauseReason | null;
  failureCode: HighlightErrorCode | null;
  /**
   * Why a FAILED job failed: one entry for each stage, code and side (empty for an older job or one that did not
   * fail). `failureCode` stays the one headline code. Bounded, plain codes (ADR-305).
   */
  failureReasons: HighlightFailureReasonView[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  sourceExpiresAt: string | null;
  /** When the results stop being downloadable. Set when the job finishes; null until then. */
  clipsExpireAt: string | null;
  /**
   * The download time is over (server clock): the results are refused and wiped. Getting them
   * again takes a new job, charged like any other.
   */
  resultsExpired: boolean;
  /**
   * ADR-270: the job did not succeed (FAILED, CANCELLED or COMPLETED_PARTIAL) and is not being
   * deleted, so `GET /highlights/jobs/:id/retry-draft` can restore its choices.
   */
  retryable: boolean;
  /**
   * ADR-280: a job that delivered no clip is refunded in full, automatically and once. Null for a
   * job that is owed nothing back. Absent from an older server.
   */
  refund?: HighlightRefundView | null;
};

export type HighlightRefundView = {
  status: HighlightRefundStatus;
  /** What went back to the wallet. Null while PENDING; 0 when the job had taken nothing. */
  amountMicroUsd: number | null;
};

export type HighlightJobDetail = HighlightJobSummary & {
  /** The download time this job was started under, in hours after it finishes. */
  resultRetentionHours: number;
  settings: HighlightJobSettings;
  models: HighlightJobModelView[];
  publish: HighlightPublishSettings;
  policyVersion: number;
  estimateLowMicroUsd: number;
  estimateHighMicroUsd: number;
  rightsAttested: boolean;
  youtubeUpload: HighlightYoutubeAvailability;
  /**
   * ADR-260: why the auto-upload chosen at creation uploaded nothing (the video is not on the connected
   * channel), as an existing error code; null when there is nothing to say. Absent from an older server.
   */
  autoUploadNote?: HighlightErrorCode | null;
  stages: HighlightStageView[];
  researchNotes: HighlightResearchNoteView[];
};

/** `GET /highlights/jobs?cursor&limit` (limit at most 50). */
export type HighlightJobListResponse = {
  items: HighlightJobSummary[];
  nextCursor: string | null;
};

/**
 * `GET /highlights/jobs/:id/retry-draft` (owner only, same feature gate as creating; ADR-270): the
 * choices of an unsuccessful job, to fill the wizard again. Nothing is created or charged: the user
 * checks the source again, sees a fresh price and confirms through `POST /highlights/jobs`.
 */
export type HighlightRetryDraftResponse = {
  sourceKind: HighlightSourceKind;
  /** The watch URL of a LINK job, to check again; null for an upload. */
  link: string | null;
  /**
   * READY with its `source` while the unsuccessful job's uploaded file is still kept (24 hours by
   * default); null for a link, and once the file is gone or another job took it.
   */
  upload: HighlightUploadView | null;
  settings: HighlightJobSettings;
  /** The picks the user chose, in order (never the replacements). */
  models: HighlightModelRef[];
  /** The upload choices of a job that asked for auto-upload; null when it did not. */
  publish: HighlightPublishSettings | null;
};
