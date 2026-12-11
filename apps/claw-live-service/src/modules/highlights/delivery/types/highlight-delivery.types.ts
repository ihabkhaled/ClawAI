import type { HighlightMediaDisposition, HighlightRenditionAspect } from '@claw/shared-types';
import type { Readable } from 'node:stream';

import type { HighlightAssetKind } from '../../../../generated/prisma';
import type { HighlightRangeKind } from '../enums/highlight-range-kind.enum';

export type HighlightMediaClaims = {
  userId: string;
  clipId: string;
  assetId: string;
  disposition: HighlightMediaDisposition;
  /** Epoch milliseconds. */
  expiresAtMs: number;
};

/** A ready rendition of a downloadable clip. */
export type HighlightMediaRendition = {
  aspect: HighlightRenditionAspect;
  renderVersion: number;
  videoAssetId: string | null;
  thumbnailAssetId: string | null;
  captionsAssetId: string | null;
};

/** A clip its owner may download from, with its ready renditions. */
export type HighlightMediaClip = {
  id: string;
  jobId: string;
  rank: number;
  title: string;
  /** The end of the job's download time; null while the job runs. No link outlives it. */
  availableUntil: Date | null;
  renditions: HighlightMediaRendition[];
};

export type HighlightMediaAsset = {
  kind: HighlightAssetKind;
  relativePath: string;
  bytes: bigint;
  sha256: string;
  createdAt: Date;
};

export type HighlightResolvedRange =
  | { kind: HighlightRangeKind.FULL }
  | { kind: HighlightRangeKind.UNSATISFIABLE }
  | { kind: HighlightRangeKind.PARTIAL; start: number; end: number };

export type HighlightMediaNameInput = {
  title: string;
  rank: number;
  aspect: HighlightRenditionAspect;
  kind: HighlightAssetKind;
};

/** A file, or one range of it, ready to send. */
export type HighlightMediaFile = {
  stream: Readable;
  totalBytes: number;
  /** Present for a 206 response. */
  range: { start: number; end: number } | null;
  contentType: string;
  contentDisposition: string;
} & HighlightMediaValidators;

/** What tells an interrupted download that the file it continues is still the same one. */
export type HighlightMediaValidators = {
  etag: string;
  lastModified: string;
};

export type HighlightMediaRangeHeaders = {
  range: string | undefined;
  ifRange: string | undefined;
};

/** What the file route sends; a null stream is a range past the end (416). */
export type HighlightMediaResponse = HighlightMediaFile | { stream: null; totalBytes: number };

/** The recorded file a verified token stands for. */
export type HighlightMediaTarget = {
  clip: HighlightMediaClip;
  rendition: HighlightMediaRendition;
  asset: HighlightMediaAsset;
  contentType: string;
};
