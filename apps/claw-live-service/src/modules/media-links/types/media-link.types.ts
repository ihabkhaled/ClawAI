import type {
  FileOrigin,
  MediaLinkCaptionSource,
  MediaLinkDescribeItem,
  MediaLinkDescription,
} from '@claw/shared-types';
import type { z } from 'zod';

import type { mediaLinkEntrySchema, mediaLinkInfoSchema } from '../schemas/media-link-info.schema';

export type MediaLinkInfo = z.infer<typeof mediaLinkInfoSchema>;
/** One entry of a reply, or the reply itself: what tells a video from a picture. */
export type MediaLinkMediaFields = z.infer<typeof mediaLinkEntrySchema>;

/** What a link says about itself, cleaned and capped. */
export type MediaLinkFacts = {
  title: string;
  description: string;
  uploader: string | null;
  tags: string[];
  /** Null for an image or text post. */
  durationSeconds: number | null;
  thumbnailUrl: string | null;
};

export type MediaLinkCaptionTrack = { key: string; source: MediaLinkCaptionSource };

export type MediaLinkCaptions = Pick<
  MediaLinkDescription,
  'captionLanguage' | 'captionSource' | 'transcript'
>;

/** One link's answer, before the pasted address is put on it. */
export type MediaLinkRead =
  | Omit<Extract<MediaLinkDescribeItem, { ok: true }>, 'url'>
  | Omit<Extract<MediaLinkDescribeItem, { ok: false }>, 'url'>;

export type MediaLinkProbe = {
  facts: MediaLinkFacts;
  info: MediaLinkInfo;
  /** The tool's JSON as printed, for `--load-info-json`. */
  raw: string;
  /** The picture of a post with no video, else null. */
  imageUrl: string | null;
  /** The YouTube player client that answered; the download asks the same one. */
  variant: readonly string[];
};

export type MediaLinkToolRequest = {
  args: readonly string[];
  maxWireBytes: bigint;
  timeoutMs: number;
  maxOutputBytes: number;
  signal: AbortSignal;
};

export type MediaLinkToolResult = { exitCode: number | null; stdout: string; lines: string[] };

export type MediaLinkMedia = { path: string; extension: string; mimeType: string; bytes: number };

/**
 * Where a platform file came from (`FileProvenance` of the file contract, all parts present). Every
 * file this service stores from a link carries it, and file-service gives it to whatever is made from it.
 */
export type MediaLinkProvenance = {
  origin: FileOrigin.PLATFORM;
  platform: string;
  /** SHA-256 (first 16 hex) of the canonical watch URL: identifies the source without keeping it. */
  sourceHash: string;
};

export type MediaLinkStoreRequest = {
  userId: string;
  filename: string;
  mimeType: string;
  path: string;
  provenance: MediaLinkProvenance;
};

/** The whole request's signal (its caller and its time limit) and when that limit ends. */
export type MediaLinkDeadline = { signal: AbortSignal; endsAt: number };
