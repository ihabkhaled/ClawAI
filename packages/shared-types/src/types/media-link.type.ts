import type { MediaLinkCaptionSource } from '../enums/media-link-caption-source.enum';
import type { MediaLinkFailureCode } from '../enums/media-link-failure-code.enum';

/** `POST /api/v1/internal/media-links/describe` on live-service: public metadata and captions, no download. */
export type MediaLinkDescribeRequest = {
  userId: string;
  /** At most 3. Only links on the platform registry are read; the rest answer UNSUPPORTED_LINK. */
  urls: string[];
  /** Caption languages to prefer, best first (ISO 639-1). */
  preferredLanguages: string[];
};

export type MediaLinkCaptionCue = { startMs: number; text: string };

/** Everything here is text a stranger wrote: untrusted, to be fenced before a model reads it. */
export type MediaLinkDescription = {
  platform: string;
  canonicalUrl: string;
  title: string;
  description: string;
  uploader: string | null;
  tags: string[];
  /** Null for an image or text post. */
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  captionLanguage: string | null;
  captionSource: MediaLinkCaptionSource | null;
  transcript: MediaLinkCaptionCue[];
};

export type MediaLinkDescribeItem =
  | { url: string; ok: true; description: MediaLinkDescription }
  | {
      url: string;
      ok: false;
      code: MediaLinkFailureCode;
      /**
       * Present when only the captions could not be read: the public text, with an empty transcript. Whether the video
       * has captions is UNKNOWN, so a caller must never download or charge for such an item.
       */
      description?: MediaLinkDescription;
    };

export type MediaLinkDescribeResponse = { items: MediaLinkDescribeItem[] };

/**
 * `POST /api/v1/internal/media-links/fetch` on live-service: downloads one public video, scans it and
 * stores it as the user's own file, so the existing attachment pipeline can transcribe and watch it.
 */
export type MediaLinkFetchRequest = {
  userId: string;
  url: string;
  /**
   * The user's plan limit; a longer video is refused with TOO_LONG before it is downloaded. 0 means
   * "a picture only": no video is ever downloaded for it. A stored picture answers `durationSeconds: 0`.
   */
  maxDurationSeconds: number;
};

export type MediaLinkFetchResponse =
  | { ok: true; fileId: string; durationSeconds: number; title: string }
  | { ok: false; code: MediaLinkFailureCode };
