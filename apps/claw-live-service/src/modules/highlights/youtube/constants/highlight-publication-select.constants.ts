import {
  HighlightClipStatus,
  HighlightRenditionStatus,
  type Prisma,
} from '../../../../generated/prisma';

const readyRenditions = {
  where: { status: HighlightRenditionStatus.READY },
  orderBy: { renderVersion: 'desc' },
  select: { id: true, aspect: true, renderVersion: true, status: true, videoAssetId: true },
} satisfies Prisma.HighlightClip$renditionsArgs;

const clipFields = {
  id: true,
  jobId: true,
  rank: true,
  startMs: true,
  endMs: true,
  status: true,
  title: true,
  description: true,
  tags: true,
  language: true,
  renditions: readyRenditions,
} satisfies Prisma.HighlightClipSelect;

/** Which channel a YouTube-link source was proven to belong to (ADR-258). */
const sourceFields = { sourceChannelId: true } as const;

/** What says whether the job's results may still be sent anywhere. */
const deadlineFields = { clipsExpireAt: true, resultsWipedAt: true } as const;

/** A clip with what publishing it needs. PRIVATE: the job's URLs are only checked, never copied. */
export const HIGHLIGHT_PUBLISH_CLIP_SELECT = {
  ...clipFields,
  job: {
    select: { platform: true, watchUrl: true, sourceUrl: true, ...sourceFields, ...deadlineFields },
  },
} satisfies Prisma.HighlightClipSelect;

export const HIGHLIGHT_AUTO_JOB_SELECT = {
  id: true,
  userId: true,
  status: true,
  platform: true,
  watchUrl: true,
  sourceUrl: true,
  ...sourceFields,
  aspect: true,
  visibility: true,
  autoUpload: true,
  youtubeAccountId: true,
  publishDefaults: true,
  ...deadlineFields,
  clips: {
    where: { status: HighlightClipStatus.READY },
    orderBy: { rank: 'asc' },
    // The explanation decides whether a clip may upload by itself.
    select: { ...clipFields, explanation: true },
  },
} satisfies Prisma.HighlightJobSelect;

export const HIGHLIGHT_UPLOAD_INCLUDE = {
  account: true,
  rendition: { select: { status: true, videoAssetId: true, clip: { select: { status: true } } } },
  job: {
    select: {
      status: true,
      platform: true,
      watchUrl: true,
      sourceUrl: true,
      ...sourceFields,
      ...deadlineFields,
    },
  },
} satisfies Prisma.HighlightPublicationInclude;
