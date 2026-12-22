import {
  HighlightAspect,
  HighlightCategory,
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightPauseReason,
  HighlightPublicationStatus,
  HighlightRenditionAspect,
  HighlightRenditionStatus,
  HighlightSourceKind,
  HighlightStage,
  HighlightStageStatus,
  HighlightTiktokPostStatus,
  HighlightUploadStatus,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import * as prismaEnums from '../../../../generated/prisma';

// The database enums and the @claw/shared-types enums hold the same strings but are different
// TypeScript types. This spec keeps the two families from drifting apart.
const PAIRS: ReadonlyArray<[string, Record<string, string>, Record<string, string>]> = [
  ['HighlightJobStatus', HighlightJobStatus, prismaEnums.HighlightJobStatus],
  ['HighlightStage', HighlightStage, prismaEnums.HighlightStage],
  ['HighlightStageStatus', HighlightStageStatus, prismaEnums.HighlightStageStatus],
  ['HighlightPauseReason', HighlightPauseReason, prismaEnums.HighlightPauseReason],
  ['HighlightAspect', HighlightAspect, prismaEnums.HighlightAspect],
  ['HighlightRenditionAspect', HighlightRenditionAspect, prismaEnums.HighlightRenditionAspect],
  ['HighlightVisibility', HighlightVisibility, prismaEnums.HighlightVisibility],
  ['HighlightSourceKind', HighlightSourceKind, prismaEnums.HighlightSourceKind],
  ['HighlightUploadStatus', HighlightUploadStatus, prismaEnums.HighlightUploadStatus],
  ['HighlightCategory', HighlightCategory, prismaEnums.HighlightCategory],
  ['HighlightClipStatus', HighlightClipStatus, prismaEnums.HighlightClipStatus],
  ['HighlightTiktokPostStatus', HighlightTiktokPostStatus, prismaEnums.HighlightTiktokPostStatus],
  ['HighlightRenditionStatus', HighlightRenditionStatus, prismaEnums.HighlightRenditionStatus],
  [
    'HighlightPublicationStatus',
    HighlightPublicationStatus,
    prismaEnums.HighlightPublicationStatus,
  ],
  [
    'HighlightYoutubeAccountStatus',
    HighlightYoutubeAccountStatus,
    prismaEnums.HighlightYoutubeAccountStatus,
  ],
];

describe('Highlight enums: database and shared package', () => {
  it.each(PAIRS)(
    '%s has the same members in Prisma and in @claw/shared-types',
    (_name, shared, db) => {
      expect(Object.values(db).sort()).toEqual(Object.values(shared).sort());
    },
  );

  it('keeps the database-only enums', () => {
    expect(Object.values(prismaEnums.HighlightWorkUnitStatus)).toEqual([
      'PENDING',
      'RUNNING',
      'DONE',
      'FAILED',
    ]);
    expect(Object.values(prismaEnums.HighlightAssetKind)).toEqual([
      'SOURCE',
      'AUDIO',
      'FRAMES',
      'CLIP_VIDEO',
      'THUMBNAIL',
      'CAPTIONS',
    ]);
    expect(Object.values(prismaEnums.HighlightChargeKind)).toEqual([
      'ANALYSIS',
      'MODEL',
      'RENDER',
      'CORRECTION',
    ]);
    // What recovery counts for an open reservation. It never reaches the wire.
    expect(Object.values(prismaEnums.HighlightSpendKind)).toEqual(['FIXED', 'MODEL']);
    expect(Object.values(prismaEnums.HighlightCandidateStatus)).toEqual([
      'PROPOSED',
      'SELECTED',
      'REJECTED',
    ]);
  });
});
