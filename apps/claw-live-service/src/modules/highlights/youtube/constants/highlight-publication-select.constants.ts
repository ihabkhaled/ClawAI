/** The columns publishing reads. PRIVATE: the job's URLs are only checked, never copied. */
export const HIGHLIGHT_PUBLISH_CLIP_COLUMNS = [
  'id',
  'jobId',
  'rank',
  'startMs',
  'endMs',
  'status',
  'title',
  'description',
  'tags',
  'language',
] as const;

export const HIGHLIGHT_PUBLISH_RENDITION_COLUMNS = [
  'id',
  'aspect',
  'renderVersion',
  'status',
  'videoAssetId',
] as const;

/** Which channel a YouTube-link source was proven to belong to (ADR-258). */
export const HIGHLIGHT_PUBLISH_SOURCE_COLUMNS = ['sourceChannelId'] as const;

/** What says whether the job's results may still be sent anywhere. */
export const HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS = ['clipsExpireAt', 'resultsWipedAt'] as const;

export const HIGHLIGHT_AUTO_JOB_COLUMNS = [
  'id',
  'userId',
  'status',
  'platform',
  'watchUrl',
  'sourceUrl',
  ...HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
  'aspect',
  'visibility',
  'autoUpload',
  'youtubeAccountId',
  'publishDefaults',
  ...HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
] as const;
