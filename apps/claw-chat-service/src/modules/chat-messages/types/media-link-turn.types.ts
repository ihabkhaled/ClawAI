import type { MediaLinkCaptionCue, MediaLinkFailureCode } from '@claw/shared-types';

import type { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import type { MediaTranscriptRefusal } from '../../../common/enums/media-transcript-refusal.enum';
import type { MediaWatchRefusal } from '../../../common/enums/media-watch-refusal.enum';
import type { PlatformContentBlockedReason } from '../../../common/enums/platform-content-blocked-reason.enum';
import type { AssembledContext, FileIngestionState } from './context.types';
import type { ThreadSettings } from './execution.types';
import type { StoredPlatformContent } from './platform-content.types';

/**
 * One platform link of a turn as stored on the USER message (`metadata.mediaLinks`). Every text field was written by a
 * stranger: it is fenced before a model reads it. A follow-up reads this again, so nothing is fetched twice.
 */
export type StoredMediaLink = {
  url: string;
  origin: MediaLinkOrigin;
  platform: string;
  canonicalUrl: string;
  title: string;
  description: string;
  uploader: string | null;
  /** Null for an image or text post. */
  durationSeconds: number | null;
  captionLanguage: string | null;
  captionSource: string | null;
  transcript: MediaLinkCaptionCue[];
  /** The downloaded video, stored as the user's own file; absent when it was not watched. */
  fileId?: string;
  /** live-service refused to describe or fetch it. */
  failureCode?: MediaLinkFailureCode;
  /**
   * Only its title and description were read: whether it has captions is unknown, so it is never downloaded. Set
   * together with `failureCode`.
   */
  captionsUnread?: boolean;
  /**
   * A page read as text by research-service (a post, article, thread or video page): title, text, comments. Never
   * downloaded; `title`, `description` and `uploader` carry its title, text and author.
   */
  content?: StoredPlatformContent;
  /** research-service could not read the page: nothing of it is known. Set together with `failureCode`. */
  blockedReason?: PlatformContentBlockedReason;
  /** chat refused to download it (plan, privacy). */
  refusal?: MediaWatchRefusal;
  /** Downloaded, but the user's credit refused its transcription. */
  transcriptRefusal?: MediaTranscriptRefusal;
};

export type MediaLinkTurnInput = {
  userId: string;
  threadId: string;
  /** The user's own words: pasted links are read from here and nowhere else. */
  text: string;
  /** Result pages of chat's own web search, best first. */
  searchUrls?: readonly string[];
  /** Links earlier turns of this thread already read, so nothing is read or downloaded twice. */
  known?: readonly StoredMediaLink[];
  /** What the edited message itself had read: reused when the new text links it again, never offered otherwise. */
  reusable?: readonly StoredMediaLink[];
  /** The pasted links were read already: only the search results are new (`text` still informs the decision). */
  searchOnly?: boolean;
  /** Search videos this message already had downloaded: the per-message limit covers every search of the turn. */
  searchWatched?: number;
};

export type MediaLinkTurn = {
  links: StoredMediaLink[];
  /** The downloaded videos to attach to the turn. */
  fileIds: string[];
};

/** A search that ran after a surface built its shared context (Compare, Consensus, Escalation). */
export type SearchLinksRequest = {
  context: AssembledContext;
  userId: string;
  threadId: string;
  /** The user's prompt, for the watch decision and the caption fit. */
  question: string;
  urls: readonly string[];
  settings: ThreadSettings | undefined;
};

/** What the watch decision is shown about one video. */
export type MediaWatchCandidate = {
  title: string;
  /** Null for a picture or text post. */
  durationSeconds: number | null;
  hasCaptions: boolean;
  origin: MediaLinkOrigin;
  /** Read by an earlier turn of the thread, not part of this message. */
  earlier?: boolean;
};

export type MediaWatchDecision = {
  /** 1-based numbers of the candidates that must be downloaded and watched. */
  watch: number[];
};

/** What file-service's ingestion-state route answers, as far as a linked download needs it. */
export type FileIngestionAnswer = {
  ingestionStatus: FileIngestionState;
  /** Set when the user's credit refused the transcription. */
  creditRefusal?: string;
};

/** A link as a model is sent it, and whether anything of it was left out. */
export type ScreenedLink = { link: StoredMediaLink; withheld: boolean };
