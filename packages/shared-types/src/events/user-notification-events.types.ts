import type { UserNotificationAudience } from '../enums/user-notification-audience.enum';
import type { UserNotificationKind } from '../enums/user-notification-kind.enum';

/**
 * One notification for one user. It carries no sentence: the receiver picks the words from
 * `kind` in the user's own language. `params` holds only short, non-secret values (a title).
 */
export interface UserNotificationRequestedPayload {
  /** Same key = same notification. A redelivered event never makes a second one. */
  dedupeKey: string;
  /** The one recipient. Send an empty string when `audience` is set. */
  userId: string;
  /** Set to tell a whole group instead of one user; the dedupe key then applies to each member. */
  audience?: UserNotificationAudience;
  kind: UserNotificationKind;
  /** A path inside the portal, starting with `/`. */
  link: string;
  params: Record<string, string>;
}

/**
 * The `params` of the Highlight Studio kinds. HIGHLIGHTS_READY and HIGHLIGHTS_FAILED link to
 * `/highlights/<jobId>`; YOUTUBE_REAUTH_REQUIRED links to `/highlights?panel=youtube` (the
 * connected-channels panel, where the user reconnects).
 *
 * Counts only, never text: a notification carries no video title, channel title, URL or token. A
 * title is chosen by whoever uploaded the video, and a notification row and a sent email outlive
 * the job the user later deletes. Every text and email is therefore fixed copy.
 *
 * HIGHLIGHTS_READY also carries `availableUntil`: the ISO time after which the results are wiped
 * (ADR-249). The receiver states it in the user's language.
 *
 * Rules for the sender (live-service, WP3):
 * - HIGHLIGHTS_FAILED is sent only for a job that ended FAILED, never for a cancel or a delete (a
 *   deleted job's link is a 404).
 * - The dedupe key (auth keeps `(userId, dedupeKey)` unique and drops a repeat) is
 *   `hl:<jobId>:finished` for the two job kinds and `hl-yt-reauth:<accountId>:<tokenVersion>` for
 *   YOUTUBE_REAUTH_REQUIRED, so a channel that needs reconnecting a second time still notifies.
 */
export interface HighlightNotificationParams {
  /** Clips ready, as a decimal string. "0" for HIGHLIGHTS_FAILED; YOUTUBE_REAUTH_REQUIRED sends none. */
  readyCount: string;
  /** HIGHLIGHTS_READY only: the ISO time until which the results can be downloaded. */
  availableUntil?: string;
}

/**
 * The `params` of the Threads community kinds (THREAD_COMMENTED, THREAD_COMMENT_REPLIED,
 * THREAD_MENTIONED, THREAD_REACTED, THREAD_COMMENT_REACTED, THREAD_CHANGE_REQUESTED, THREAD_CHANGE_ACCEPTED, THREAD_CHANGE_APPLIED, THREAD_CHANGE_DECLINED). All values
 * are short single-line strings; they are plain text, never HTML, and must be escaped on render.
 * `actorName` may be an empty string when the name could not be looked up: render a generic
 * "Someone". The link is the Thread page; comment kinds end in `#comment-<commentId>`.
 */
export interface ThreadCommunityNotificationParams {
  /** Display name of the person who acted (first + last name, else username). Max 100 chars. */
  actorName: string;
  actorUsername: string;
  /** Thread title, cleaned and cut to 120 chars. */
  title: string;
  /** First 120 chars of the comment or suggestion, one line. Empty for reactions. */
  excerpt: string;
}
