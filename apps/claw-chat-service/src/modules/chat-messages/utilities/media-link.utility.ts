import type { MediaLinkDescription, MediaLinkFailureCode } from '@claw/shared-types';

import { detectPromptUrls } from '../../../common/utilities/prompt-url.utility';
import { userTypedMediaUrls } from '../../../common/utilities/user-media-url.utility';
import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import {
  EVIDENCE_SOURCE_URL_PATTERN,
  MEDIA_LINK_MAX_CARRIED,
  MEDIA_LINK_MAX_PASTED_READ,
  MEDIA_LINK_MAX_SEARCH_DESCRIBED,
  MEDIA_LINK_STORED_CAPTION_MAX_CHARS,
  MEDIA_LINK_STORED_DESCRIPTION_MAX_CHARS,
  MEDIA_LINK_STORED_TITLE_MAX_CHARS,
  PLATFORM_CONTENT_SITE_NAMES,
  SEARCHED_VIDEOS_NOTE,
} from '../constants/media-link.constants';
import type { AssembledContext } from '../types/context.types';
import type { StoredMediaLink } from '../types/media-link-turn.types';
import { sanitizeWebSourceUrl } from './untrusted-fence.utility';

/** The links the user wrote that may be platform pages. Direct media files are research-service's (ADR-251). */
export function pastedMediaCandidates(text: string): string[] {
  const direct = new Set(userTypedMediaUrls(text));
  return detectPromptUrls(text)
    .filter((url) => !direct.has(url))
    .slice(0, MEDIA_LINK_MAX_PASTED_READ);
}

/** The first result pages of a search, never one the user pasted. */
export function searchMediaCandidates(
  urls: readonly string[],
  pasted: readonly string[],
): string[] {
  const skip = new Set(pasted);
  return [...new Set(urls)]
    .filter((url) => /^https?:\/\//iu.test(url) && !skip.has(url))
    .slice(0, MEDIA_LINK_MAX_SEARCH_DESCRIBED);
}

/** The result pages of a research run, best first. Read defensively: the bundle is another service's JSON. */
export function searchUrlsOfRun(run: { bundle: object } | null): string[] {
  const items = (run?.bundle as { items?: unknown } | undefined)?.items;
  return Array.isArray(items)
    ? items.flatMap((item: unknown) => {
        const url = (item as { url?: unknown } | null)?.url;
        return typeof url === 'string' ? [url] : [];
      })
    : [];
}

/** The metadata of an edited message without what the old text linked to: its links and their downloads. */
export function withoutMediaLinks(metadata: unknown): Record<string, unknown> | null {
  if (!hasPreparedMediaLinks(metadata)) {
    return null;
  }
  const { mediaLinks: _links, fileIds, ...rest } = metadata as Record<string, unknown>;
  const downloaded = new Set(storedMediaLinksOf(metadata).map((link) => link.fileId));
  const kept = Array.isArray(fileIds) ? fileIds.filter((id) => !downloaded.has(id as string)) : [];
  return kept.length > 0 ? { ...rest, fileIds: kept } : rest;
}

/** The page URLs inside a lab's `web_source` evidence block, in order. */
export function urlsOfEvidenceBlock(evidence: string): string[] {
  return [...evidence.matchAll(EVIDENCE_SOURCE_URL_PATTERN)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

/**
 * What the user and the model call the platform: the site of the link's canonical address. live-service sends its
 * internal platform code (`YOUTUBE`, `GOOGLE_DRIVE`), which neither may see.
 */
export function mediaLinkSiteName(address: string): string {
  // Not an address: a platform's display name (research-service sends no address with a refusal).
  return URL.canParse(address)
    ? new URL(address).hostname.replace(/^www\./u, '')
    : (new Map(Object.entries(PLATFORM_CONTENT_SITE_NAMES)).get(address.trim().toLowerCase()) ??
        '');
}

export function storedLinkFrom(
  url: string,
  origin: MediaLinkOrigin,
  description: MediaLinkDescription,
): StoredMediaLink {
  return {
    url,
    origin,
    platform: description.platform,
    canonicalUrl: description.canonicalUrl,
    // A post may have no title: the work log still has to name it.
    title: (description.title || mediaLinkSiteName(description.canonicalUrl)).slice(
      0,
      MEDIA_LINK_STORED_TITLE_MAX_CHARS,
    ),
    description: description.description.slice(0, MEDIA_LINK_STORED_DESCRIPTION_MAX_CHARS),
    uploader: description.uploader,
    durationSeconds: description.durationSeconds,
    captionLanguage: description.captionLanguage,
    captionSource: description.captionSource,
    transcript: boundedCues(description.transcript),
  };
}

/**
 * A video whose captions could not be read (ADR-271): its title and description, no transcript, and a failure code, so
 * nothing downloads it and a later message that links it reads it again.
 */
export function captionsUnreadLinkFrom(
  url: string,
  origin: MediaLinkOrigin,
  description: MediaLinkDescription,
  failureCode: MediaLinkFailureCode,
): StoredMediaLink {
  return {
    ...storedLinkFrom(url, origin, description),
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    failureCode,
    captionsUnread: true,
  };
}

function boundedCues(cues: MediaLinkDescription['transcript']): MediaLinkDescription['transcript'] {
  let used = 0;
  const kept: MediaLinkDescription['transcript'] = [];
  for (const cue of cues) {
    used += cue.text.length;
    if (used > MEDIA_LINK_STORED_CAPTION_MAX_CHARS) {
      break;
    }
    kept.push({ startMs: cue.startMs, text: cue.text });
  }
  return kept;
}

/** `metadata.mediaLinks` of a stored message, read defensively (untyped JSON). */
export function storedMediaLinksOf(metadata: unknown): StoredMediaLink[] {
  if (metadata === null || typeof metadata !== 'object') {
    return [];
  }
  const links = (metadata as Record<string, unknown>)['mediaLinks'];
  return Array.isArray(links) ? links.filter(isStoredMediaLink) : [];
}

/** True once link work has run for this message, even when it found nothing. */
export function hasPreparedMediaLinks(metadata: unknown): boolean {
  return (
    metadata !== null &&
    typeof metadata === 'object' &&
    Array.isArray((metadata as Record<string, unknown>)['mediaLinks'])
  );
}

function isStoredMediaLink(value: unknown): value is StoredMediaLink {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const link = value as Partial<StoredMediaLink>;
  return (
    typeof link.url === 'string' &&
    typeof link.title === 'string' &&
    typeof link.description === 'string' &&
    Array.isArray(link.transcript)
  );
}

/** One address per video: the platform's canonical one when it named it, else what was written. */
export function mediaLinkAddress(link: StoredMediaLink): string {
  return link.canonicalUrl || link.url;
}

/** Which of two copies of one video says more: a paid file, then a read that worked, then unread captions. */
function copyRank(link: StoredMediaLink): number {
  if (link.fileId !== undefined) {
    return 2;
  }
  return link.captionsUnread === true ? 0 : 1;
}

/**
 * One entry per video, in the order first seen. The copy holding the downloaded file wins over any copy without it:
 * the user paid for that file, and losing it would download and bill the video again. A copy whose captions could not
 * be read never replaces one that was read.
 */
export function oneLinkPerVideo(links: readonly StoredMediaLink[]): StoredMediaLink[] {
  const byAddress = new Map<string, StoredMediaLink>();
  for (const link of links) {
    const address = mediaLinkAddress(link);
    const kept = byAddress.get(address);
    if (kept === undefined || copyRank(link) > copyRank(kept)) {
      byAddress.set(address, link);
    }
  }
  return [...byAddress.values()];
}

/**
 * Links already read, findable by the address written and by the canonical one. A failed read is left out, so it is
 * tried again.
 */
export function knownByAddress(links: readonly StoredMediaLink[]): Map<string, StoredMediaLink> {
  const found = new Map<string, StoredMediaLink>();
  for (const link of oneLinkPerVideo(links.filter((item) => item.failureCode === undefined))) {
    found.set(link.url, link);
    found.set(mediaLinkAddress(link), link);
  }
  return found;
}

/** A link just described that turns out to be a video already downloaded keeps that file. */
export function withPaidFile(
  link: StoredMediaLink,
  known: ReadonlyMap<string, StoredMediaLink>,
): StoredMediaLink {
  const paid = known.get(mediaLinkAddress(link));
  if (link.fileId !== undefined || paid?.fileId === undefined) {
    return link;
  }
  // Nothing is missing from a video already downloaded: the copy that holds it is the better one.
  if (link.captionsUnread === true) {
    return { ...withoutRefusal(paid), url: link.url, origin: link.origin };
  }
  const { fileId, transcriptRefusal } = paid;
  return { ...link, fileId, ...(transcriptRefusal === undefined ? {} : { transcriptRefusal }) };
}

/** New message metadata that cannot drop a link, or a downloaded file, the stored row already has. */
export function keepingMediaLinks(
  stored: unknown,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const earlier = storedMediaLinksOf(stored);
  if (earlier.length === 0) {
    return next;
  }
  const mediaLinks = oneLinkPerVideo([...storedMediaLinksOf(next), ...earlier]);
  const downloaded = mediaLinks.flatMap((link) => (link.fileId === undefined ? [] : [link.fileId]));
  const attached = Array.isArray(next['fileIds']) ? (next['fileIds'] as string[]) : [];
  const fileIds = [...new Set([...attached, ...downloaded])];
  return { ...next, mediaLinks, ...(fileIds.length > 0 ? { fileIds } : {}) };
}

/** Every link of the thread's user turns, newest turn first, one per video: what a follow-up still knows. */
export function threadMediaLinks(
  messages: readonly { role: string; metadata?: unknown }[],
  max: number = MEDIA_LINK_MAX_CARRIED,
): StoredMediaLink[] {
  const newestFirst = [...messages]
    .reverse()
    .flatMap((message) => (message.role === 'USER' ? storedMediaLinksOf(message.metadata) : []));
  return oneLinkPerVideo(newestFirst).slice(0, max);
}

/** True when the context's linked-media block already holds this link. */
export function carriesMediaLink(context: { mediaLinkEvidence?: string }, url: string): boolean {
  return context.mediaLinkEvidence?.includes(`url="${sanitizeWebSourceUrl(url)}"`) === true;
}

/**
 * A context holding only what a search found in the middle of an answer: the turn's own history, files, memories and
 * evidence are already in the tool loop's messages and must not be sent twice.
 */
export function searchedVideosContext(context: AssembledContext): AssembledContext {
  const asked = context.threadMessages.at(-1);
  return {
    ...context,
    systemPrompt: null,
    systemPromptTail: null,
    platformOrigin: undefined,
    saveTurnNote: undefined,
    threadMessages:
      asked === undefined
        ? []
        : [{ ...asked, role: 'USER', content: SEARCHED_VIDEOS_NOTE, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    requestedAttachmentCount: undefined,
    earlierFileIds: undefined,
    oversizedFiles: undefined,
    workspaceCitations: [],
    researchEvidence: [],
    researchValidation: undefined,
    researchWarnings: [],
    researchRequested: false,
    researchGroundingInjected: false,
    crossThread: { ...context.crossThread, selections: [] },
    toolTurns: undefined,
    attachmentDelivery: undefined,
    mediaLinkEvidence: undefined,
    linkedMediaFileIds: undefined,
    linkedLanguageNote: undefined,
  };
}

/** Neither downloaded nor refused by live-service: it may still be watched. */
export function isUnwatchedLink(link: StoredMediaLink): boolean {
  return link.fileId === undefined && link.failureCode === undefined && link.content === undefined;
}

/**
 * What a later message may still download: only a link the user sent themselves. A video a web search found was
 * never theirs to ask for, so a follow-up does not bill it.
 */
export function isFollowUpCandidate(link: StoredMediaLink): boolean {
  return link.origin === MediaLinkOrigin.PASTED && isUnwatchedLink(link);
}

/** A refusal belongs to the turn that was refused: a later turn is judged again. */
export function withoutRefusal(link: StoredMediaLink): StoredMediaLink {
  const { refusal: _refusal, ...rest } = link;
  return rest;
}

/** The files that are downloads from a public link: their transcript is a stranger's text. */
export function linkedMediaFileIds(
  messages: readonly { role: string; metadata?: unknown }[],
): string[] {
  const ids = messages.flatMap((message) =>
    message.role === 'USER'
      ? storedMediaLinksOf(message.metadata).flatMap((link) =>
          link.fileId === undefined ? [] : [link.fileId],
        )
      : [],
  );
  return [...new Set(ids)];
}

/**
 * The metadata of a user message once its links are read: `mediaLinks` is replaced and the downloaded videos join
 * `fileIds`, so the existing video pipeline treats them as attachments of the turn.
 */
export function withMediaLinkMetadata<T extends object>(
  metadata: T | null | undefined,
  links: readonly StoredMediaLink[],
  fileIds: readonly string[],
): T & { mediaLinks: StoredMediaLink[]; fileIds?: string[] } {
  const base = (metadata ?? {}) as T & { fileIds?: string[] };
  const merged = [...new Set([...(base.fileIds ?? []), ...fileIds])];
  return {
    ...base,
    mediaLinks: [...links],
    ...(merged.length > 0 ? { fileIds: merged } : {}),
  };
}
