import {
  HighlightAspect,
  HighlightCategory,
  HighlightSourceKind,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
import type {
  HighlightJobRuntime,
  HighlightPublishDeclarations,
} from '../../contracts/types/highlight-job.types';
import type { HighlightJobRow } from '../types/highlight-engine.types';
import { asEnum } from './highlight-stored-enum.utility';

function booleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/** The upload declarations of `publish_defaults`; anything else in the column is ignored. */
export function toPublishDeclarations(
  value: unknown,
): HighlightPublishDeclarations & { notifySubscribers: boolean } {
  const stored = new Map(Object.entries(typeof value === 'object' && value !== null ? value : {}));
  return {
    madeForKids: booleanOrNull(stored.get('madeForKids')),
    paidPromotion: booleanOrNull(stored.get('paidPromotion')),
    syntheticMedia: booleanOrNull(stored.get('syntheticMedia')),
    notifySubscribers: stored.get('notifySubscribers') === true,
  };
}

/** The stored job as a stage handler sees it. A bad or missing research brief reads as none. */
export function toJobRuntime(row: HighlightJobRow): HighlightJobRuntime {
  const brief = highlightResearchBriefSchema.safeParse(row.contextBrief);
  return {
    id: row.id,
    userId: row.userId,
    planSlug: row.planSlug,
    policyVersion: row.policyVersion,
    sourceUrl: row.sourceUrl,
    sourceIdentity: row.sourceIdentity,
    platform: row.platform,
    watchUrl: row.watchUrl,
    // A row without the column reads as a link, which is what every job was before ADR-254.
    sourceKind: toEnumMember(HighlightSourceKind, row.sourceKind) ?? HighlightSourceKind.LINK,
    sourceUploadId: row.sourceUploadId ?? null,
    title: row.title,
    durationMs: row.durationMs,
    outputLanguage: asEnum(Locale, row.outputLanguage),
    aspect: asEnum(HighlightAspect, row.aspect),
    clipCount: row.clipCount,
    clipMinMs: row.clipMinMs,
    clipMaxMs: row.clipMaxMs,
    categories: row.categories.map((category) => asEnum(HighlightCategory, category)),
    userNote: row.userNote,
    styleInstructions: row.styleInstructions,
    publish: {
      ...toPublishDeclarations(row.publishDefaults),
      visibility: asEnum(HighlightVisibility, row.visibility),
      autoUpload: row.autoUpload,
      youtubeAccountId: row.youtubeAccountId,
    },
    approvedMaxMicroUsd: row.approvedMaxMicroUsd,
    picks: [...row.models]
      .sort((first, second) => first.position - second.position)
      .map(({ position, provider, model, supportsVision }) => ({
        position,
        provider,
        model,
        supportsVision,
      })),
    contextBrief: brief.success ? brief.data : null,
    sourceExpiresAt: row.sourceExpiresAt,
    createdAt: row.createdAt,
  };
}
