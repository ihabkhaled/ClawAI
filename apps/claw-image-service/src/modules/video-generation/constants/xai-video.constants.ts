// invariant(provider-limit): the shortest clip xAI documents
export const XAI_VIDEO_MIN_SECONDS = 1;
// invariant(provider-limit): the longest single clip xAI documents
export const XAI_VIDEO_MAX_SECONDS = 15;

export const XAI_VIDEO_DEFAULT_HEIGHT = 720;

export const XAI_VIDEO_ASPECT_RATIOS: readonly string[] = [
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '21:9',
  '5:2',
];

/** Heights a model may be asked for. Unlisted grok-imagine-video ids get the base set. */
export const XAI_VIDEO_BASE_HEIGHTS: readonly number[] = [480, 720];

export const XAI_VIDEO_MODEL_HEIGHTS: ReadonlyMap<string, readonly number[]> = new Map([
  ['grok-imagine-video-1.5-lite', [480, 720, 1080]],
  ['grok-imagine-video-1.5', [480, 720, 1080]],
  ['grok-imagine-video', XAI_VIDEO_BASE_HEIGHTS],
]);
