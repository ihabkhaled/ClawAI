import {
  HighlightAspect,
  HighlightCategory,
  HighlightErrorCode,
  type HighlightJobDetail,
  type HighlightJobModelView,
  type HighlightJobSettings,
  HighlightJobStatus,
  type HighlightJobSummary,
  HighlightPauseReason,
  type HighlightPublishSettings,
  HighlightRefundStatus,
  type HighlightRefundView,
  type HighlightResearchNoteView,
  HighlightSourceKind,
  HighlightStage,
  HighlightStageStatus,
  type HighlightStageView,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';

import type {
  HighlightPickReplacement,
  HighlightResearchNote,
  HighlightStageRun,
} from '../../../../generated/prisma';
import { HIGHLIGHT_UPLOAD_PLATFORM_LABEL } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_RETRYABLE_JOB_STATUSES } from '../../contracts/constants/highlight-retry.constants';
import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import {
  parseHighlightFailureReasons,
  toHighlightOwnerFailureReasons,
} from '../../contracts/schemas/highlight-failure-reasons.schema';
import { HIGHLIGHT_RESEARCH_URL_MAX_CHARS } from '../constants/highlight-job.constants';
import { highlightStoredDeclarationsSchema } from '../schemas/highlight-stored-json.schema';
import type {
  HighlightJobDetailRow,
  HighlightJobSummaryRow,
} from '../types/highlight-job-records.types';
import type { HighlightJobViewFacts } from '../types/highlight-job-view.types';

function errorCodeOf(value: string | null): HighlightErrorCode | null {
  return value === null ? null : toEnumMember(HighlightErrorCode, value);
}

function isoOrNull(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

/** Only a plain web link ever leaves the server as a link. */
export function safeHighlightLink(url: string | null): string | null {
  if (url === null || url.length > HIGHLIGHT_RESEARCH_URL_MAX_CHARS) return null;
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  const web = parsed.protocol === 'https:' || parsed.protocol === 'http:';
  return web && parsed.username === '' && parsed.password === '' ? parsed.href : null;
}

export function toHighlightJobSummary(
  row: HighlightJobSummaryRow,
  walletChargeMicroUsd: number | null,
  now: Date = new Date(),
  refund: HighlightRefundView | null = null,
): HighlightJobSummary {
  const isUpload = String(row.sourceKind) === String(HighlightSourceKind.UPLOAD);
  return {
    id: row.id,
    status: toEnumMember(HighlightJobStatus, row.status) ?? HighlightJobStatus.FAILED,
    currentStage: row.currentStage === null ? null : toEnumMember(HighlightStage, row.currentStage),
    progressPercent: row.progressPercent,
    title: row.title,
    // An uploaded video has no platform and no page: the placeholder and `upload:<id>` never leave.
    platform: isUpload ? HIGHLIGHT_UPLOAD_PLATFORM_LABEL : row.platform,
    watchUrl: isUpload ? '' : row.watchUrl,
    sourceKind: isUpload ? HighlightSourceKind.UPLOAD : HighlightSourceKind.LINK,
    durationMs: row.durationMs,
    aspect: toEnumMember(HighlightAspect, row.aspect) ?? HighlightAspect.PORTRAIT,
    clipCountRequested: row.clipCount,
    clipCountReady: row._count.clips,
    chargedMicroUsd: Number(row.chargedMicroUsd),
    approvedMaxMicroUsd: Number(row.approvedMaxMicroUsd),
    walletChargeMicroUsd,
    modelsPaidByClawAi: isHighlightPlatformPaidPlan(row.planSlug),
    pauseReason:
      row.pauseReason === null ? null : toEnumMember(HighlightPauseReason, row.pauseReason),
    failureCode: errorCodeOf(row.failureCode),
    failureReasons: toHighlightOwnerFailureReasons(
      parseHighlightFailureReasons(row.failureReasons),
    ),
    createdAt: row.createdAt.toISOString(),
    startedAt: isoOrNull(row.startedAt),
    finishedAt: isoOrNull(row.finishedAt),
    sourceExpiresAt: isoOrNull(row.sourceExpiresAt),
    clipsExpireAt: isoOrNull(row.clipsExpireAt),
    resultsExpired: isHighlightResultsExpired(row, now),
    retryable: HIGHLIGHT_RETRYABLE_JOB_STATUSES.includes(row.status),
    refund,
  };
}

/** What the user is told about the refund of a job that delivered nothing (ADR-280). */
export function toHighlightRefundView(row: {
  refundedMicroUsd: bigint | null;
}): HighlightRefundView {
  return row.refundedMicroUsd === null
    ? { status: HighlightRefundStatus.PENDING, amountMicroUsd: null }
    : { status: HighlightRefundStatus.REFUNDED, amountMicroUsd: Number(row.refundedMicroUsd) };
}

export function toHighlightPublishSettings(row: HighlightJobDetailRow): HighlightPublishSettings {
  const stored = highlightStoredDeclarationsSchema.safeParse(row.publishDefaults);
  return {
    ...(stored.success ? stored.data : {}),
    visibility: toEnumMember(HighlightVisibility, row.visibility) ?? HighlightVisibility.PRIVATE,
    autoUpload: row.autoUpload,
    youtubeAccountId: row.youtubeAccountId,
  };
}

/** What the user chose for the job. */
export function toHighlightJobSettings(row: HighlightJobDetailRow): HighlightJobSettings {
  return {
    outputLanguage:
      Object.values(Locale).find((locale) => String(locale) === row.outputLanguage) ?? Locale.EN,
    aspect: toEnumMember(HighlightAspect, row.aspect) ?? HighlightAspect.PORTRAIT,
    clipCount: row.clipCount,
    clipMinMs: row.clipMinMs,
    clipMaxMs: row.clipMaxMs,
    categories: row.categories.flatMap((category) => {
      const member = toEnumMember(HighlightCategory, category);
      return member === null ? [] : [member];
    }),
    userNote: row.userNote,
    styleInstructions: row.styleInstructions,
  };
}

function toStageViews(runs: readonly HighlightStageRun[]): HighlightStageView[] {
  return HIGHLIGHT_STAGE_ORDER.flatMap((stage) => {
    const run = runs.find((candidate) => String(candidate.stage) === String(stage));
    if (run === undefined) return [];
    const status = toEnumMember(HighlightStageStatus, run.status) ?? HighlightStageStatus.PENDING;
    return [
      {
        stage,
        status,
        unitsTotal: run.unitsTotal,
        unitsDone: run.unitsDone,
        // A code left on a stage that went on (a retried unit, a degraded fallback) is not shown:
        // only a failed stage has an error.
        errorCode: status === HighlightStageStatus.FAILED ? errorCodeOf(run.errorCode) : null,
        startedAt: isoOrNull(run.startedAt),
        finishedAt: isoOrNull(run.finishedAt),
      },
    ];
  });
}

function toResearchNoteView(note: HighlightResearchNote): HighlightResearchNoteView {
  return {
    query: note.query,
    title: note.title,
    snippet: note.snippet,
    host: note.host,
    url: safeHighlightLink(note.url),
  };
}

/**
 * The picks as the user sees them: a pick that was replaced (ADR-255) is the model that really
 * answers for it now, and says which model it replaced.
 */
function toModelViews(row: HighlightJobDetailRow): HighlightJobModelView[] {
  return row.models.map((model) => {
    const latest = row.pickReplacements
      .filter((replacement) => replacement.position === model.position)
      .reduce<HighlightPickReplacement | null>(
        (best, item) => (best === null || item.sequence > best.sequence ? item : best),
        null,
      );
    return latest === null
      ? {
          position: model.position,
          provider: model.provider,
          model: model.model,
          supportsVision: model.supportsVision,
        }
      : {
          position: model.position,
          provider: latest.provider,
          model: latest.model,
          supportsVision: latest.supportsVision,
          replacedFrom: { provider: model.provider, model: model.model },
        };
  });
}

/** The owner's job. The pasted source URL is private and never part of a view. */
export function toHighlightJobDetail(
  row: HighlightJobDetailRow,
  facts: HighlightJobViewFacts,
  now: Date = new Date(),
): HighlightJobDetail {
  const summary = toHighlightJobSummary(row, facts.walletChargeMicroUsd, now, facts.refund);
  return {
    ...summary,
    resultRetentionHours: facts.resultRetentionHours,
    settings: toHighlightJobSettings(row),
    models: toModelViews(row),
    publish: toHighlightPublishSettings(row),
    policyVersion: row.policyVersion,
    estimateLowMicroUsd: Number(row.estimateLowMicroUsd),
    estimateHighMicroUsd: Number(row.estimateHighMicroUsd),
    rightsAttested: facts.rightsAttested,
    youtubeUpload: facts.youtubeUpload,
    // ADR-260: only an existing error code ever leaves the server here.
    autoUploadNote: errorCodeOf(row.autoUploadNote),
    stages: toStageViews(row.stageRuns),
    // Research notes are part of the results: gone with them (ADR-249).
    researchNotes: summary.resultsExpired ? [] : row.researchNotes.map(toResearchNoteView),
  };
}
