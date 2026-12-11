import type { HighlightClipFraming, HighlightRenditionAspect } from '@claw/shared-types';
import type { z } from 'zod';

import type { BoundedProcessOptions } from '../../../../common/utilities/process.types';
import type { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import type {
  highlightRenderResultSchema,
  highlightRenderUnitInputSchema,
  highlightStoredRenderFileSchema,
} from '../schemas/highlight-render.schema';

export type HighlightRenderTier = {
  shortSide: number;
  longSide: number;
  maxRate: string;
  bufferSize: string;
};

export type HighlightFrameSize = {
  width: number;
  height: number;
};

/** Everything about the output picture, decided from the probed source and the plan. */
export type HighlightRenderGeometry = HighlightFrameSize & {
  tier: HighlightRenderTier;
  layout: HighlightRenderLayout;
  fps: number;
  /** CROP only: the source's width over its height, and where the cut window sits. */
  sourceAspect?: number;
  focus?: HighlightCropFocus;
};

/** Where the crop window sits in the room it has: 0 is left or top, 0.5 the middle, 1 right or bottom. */
export type HighlightCropFocus = {
  x: number;
  y: number;
};

/** What the geometry is decided from. */
export type HighlightGeometryInput = {
  sourceWidth: number | null;
  sourceHeight: number | null;
  sourceFps: number | null;
  aspect: HighlightRenditionAspect;
  /** The plan's largest short side (720 or 1080). */
  maxOutputHeight: number;
  /** FIT (the default) keeps the whole picture; FILL crops it to the shape. */
  framing?: HighlightClipFraming;
};

/** The first loudness pass's measured values, already clamped finite numbers. */
export type HighlightLoudnessMeasurement = {
  integrated: number;
  truePeak: number;
  range: number;
  threshold: number;
  offset: number;
};

export type HighlightCutRange = {
  startMs: number;
  durationMs: number;
};

export type HighlightVideoArgsInput = {
  sourcePath: string;
  outputPath: string;
  cut: HighlightCutRange;
  geometry: HighlightRenderGeometry;
  threads: number;
  hasAudio: boolean;
  loudness: HighlightLoudnessMeasurement | null;
  /** The caption file, or null for a clip without captions. */
  assPath: string | null;
};

export type HighlightFocusArgsInput = {
  sourcePath: string;
  outputPath: string;
  cut: HighlightCutRange;
  threads: number;
};

export type HighlightThumbnailArgsInput = {
  sourcePath: string;
  outputPath: string;
  cut: HighlightCutRange;
  geometry: HighlightRenderGeometry;
  threads: number;
  quality: number;
};

/** One bounded ffmpeg run. The stdout cap is fixed; every run can be aborted. */
export type HighlightFfmpegRunOptions = Pick<
  BoundedProcessOptions,
  'timeoutMs' | 'stallTimeoutMs' | 'onStderrLine'
> & {
  signal: AbortSignal;
};

export type HighlightLoudnessArgsInput = {
  sourcePath: string;
  cut: HighlightCutRange;
  threads: number;
};

export type HighlightRenderUnitInput = z.infer<typeof highlightRenderUnitInputSchema>;
export type HighlightRenderResult = z.infer<typeof highlightRenderResultSchema>;
export type HighlightRenderedResult = Extract<HighlightRenderResult, { videoFile: unknown }>;
export type HighlightStoredRenderFile = z.infer<typeof highlightStoredRenderFileSchema>;

/** The caption files of one rendition, or null for a clip without speech. */
export type HighlightCaptionFiles = {
  /** The ASS document to burn in. */
  assDocument: string | null;
  /** The SubRip file offered for download. */
  srtDocument: string | null;
};

/** One render of one clip in one shape, once the clip, source and captions are known. */
export type HighlightRenderRequest = HighlightCaptionFiles & {
  jobId: string;
  renditionId: string;
  generation: number;
  sourcePath: string;
  cut: HighlightCutRange;
  geometry: HighlightRenderGeometry;
  threads: number;
  hasAudio: boolean;
  signal: AbortSignal;
  progress: (fraction: number) => void;
};

/** The temporary directory of one rendition and lease generation. */
export type HighlightRenderDirectory = {
  path: string;
  generation: number;
};

/** The finished files of one directory, before they go to the clip volume. */
export type HighlightProducedPaths = {
  video: HighlightRenderedVideo;
  thumbnail: string | null;
  captions: string | null;
};

/** A verified video file under its final name in the unit's directory. */
export type HighlightRenderedVideo = {
  path: string;
  durationMs: number;
  loudnessNormalized: boolean;
};

/** The files one render stored on the clip volume. */
export type HighlightRenderFiles = {
  videoFile: HighlightStoredRenderFile;
  thumbnailFile: HighlightStoredRenderFile | null;
  captionsFile: HighlightStoredRenderFile | null;
  durationMs: number;
  loudnessNormalized: boolean;
};
