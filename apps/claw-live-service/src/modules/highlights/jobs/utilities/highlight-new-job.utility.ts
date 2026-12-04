import { type HighlightModelAdmissionView, HighlightSourceKind } from '@claw/shared-types';

import type {
  HighlightNewJobData,
  HighlightNewJobModel,
} from '../types/highlight-job-records.types';
import type { HighlightNewJobSource } from '../types/highlight-new-job.types';
import { toHighlightDeclarations } from './highlight-publish.utility';

/** The row of an admitted job: the checked probe claims, the settings and the approved money. */
export function toHighlightNewJob(source: HighlightNewJobSource): HighlightNewJobData {
  const { claims, settings, estimate } = source.quote;
  return {
    planSlug: source.caller.planSlug ?? '',
    requestHash: source.requestHash,
    sourceUrl: claims.sourceUrl,
    sourceIdentity: claims.sourceIdentity,
    platform: claims.platform,
    watchUrl: claims.watchUrl,
    ...(claims.upload === undefined
      ? {}
      : { sourceKind: HighlightSourceKind.UPLOAD, sourceUploadId: claims.upload.uploadId }),
    title: claims.title,
    durationMs: claims.durationMs,
    outputLanguage: settings.outputLanguage,
    aspect: settings.aspect,
    clipCount: settings.clipCount,
    clipMinMs: settings.clipMinMs,
    clipMaxMs: settings.clipMaxMs,
    categories: [...settings.categories],
    userNote: settings.userNote,
    styleInstructions: settings.styleInstructions,
    visibility: source.publish.visibility,
    autoUpload: source.publish.autoUpload,
    youtubeAccountId: source.youtubeAccountId,
    publishDefaults: toHighlightDeclarations(source.publish),
    policyVersion: source.caller.policy.version,
    estimateLowMicroUsd: estimate.lowMicroUsd,
    estimateHighMicroUsd: estimate.highMicroUsd,
    approvedMaxMicroUsd: BigInt(source.approvedMaxMicroUsd),
  };
}

/** The picks in the user's order: position 0 leads and writes the copy. */
export function toHighlightNewModels(
  admissions: readonly HighlightModelAdmissionView[],
): HighlightNewJobModel[] {
  return admissions.map((admission, position) => ({
    position,
    provider: admission.provider,
    model: admission.model,
    supportsVision: admission.supportsVision,
  }));
}
