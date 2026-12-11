import type {
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentTranscriptLine,
} from './platform-content.types';

/** One caption file a platform publishes for a video or an episode (WebVTT or SRT). */
export type PlatformCaptionTrack = {
  url: string;
  language?: string | undefined;
  /** The platform says speech recognition wrote it, not a person. */
  automatic?: boolean | undefined;
  /** The platform says this is the language that is spoken. */
  original?: boolean | undefined;
  /** Only part of the captions is in this file. */
  partial?: boolean | undefined;
};

/** The tracks a platform lists (none = it publishes no captions here), or why the list could not be read. */
export type PlatformCaptionList = readonly PlatformCaptionTrack[] | PlatformContentBlocked;

/** How an adapter made by a factory finds the captions of one matched link. */
export type PlatformCaptionSource = {
  /** The hosts the list and the caption files are on, added to the adapter's own. */
  hosts: readonly string[];
  tracks(match: PlatformContentMatch, ctx: PlatformContentContext): Promise<PlatformCaptionList>;
};

export type PlatformTranscriptText = {
  lines: PlatformContentTranscriptLine[];
  /** The file was longer than what is kept. */
  cut: boolean;
};
