import type { HighlightRenditionAspect } from '@claw/shared-types';

import type { HighlightClipStatus } from '../../../../generated/prisma';
import type { InputJsonObject, JsonValue } from '../../contracts/types/highlight-json.types';

export type HighlightRenderClip = {
  id: string;
  jobId: string;
  rank: number;
  startMs: number;
  endMs: number;
  status: HighlightClipStatus;
  /** Stored caption cues, validated by the reader. */
  captions: JsonValue;
};

export type HighlightRenderableClip = {
  id: string;
};

/** A live clip with the rendition a unit is about to render. */
export type HighlightClaimedRendition = {
  clip: HighlightRenderClip;
  renditionId: string;
};

export type HighlightClaimRequest = {
  jobId: string;
  clipId: string;
  aspect: HighlightRenditionAspect;
  renderVersion: number;
};

export type HighlightRenditionReady = {
  renditionId: string;
  videoAssetId: string;
  thumbnailAssetId: string | null;
  captionsAssetId: string | null;
  sizeBytes: bigint;
  durationMs: number;
  width: number;
  height: number;
  spec: InputJsonObject;
};

export type HighlightTranscriptLine = {
  startMs: number;
  endMs: number;
  text: string;
  language: string | null;
  /** The stored Json of the measured pauses. */
  pauses?: unknown;
};
