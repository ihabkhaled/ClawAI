import {
  TRANSCRIPT_MAX_CUES,
  TRANSCRIPT_MAX_INPUT_CHARS,
} from '../../../common/constants/media-research.constants';
import { PLATFORM_HTML_ENTITIES } from '../../platforms/constants/platform-api.constants';
import { parseTimedText, transcriptSegments } from '../../research/utilities/transcript.utility';
import { PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES } from '../constants/platform-content.constants';
import {
  PLATFORM_CONTENT_ACCEPT_CAPTIONS,
  PLATFORM_TRANSCRIPT_AUTOMATIC_WARNING,
  PLATFORM_TRANSCRIPT_CUT_WARNING,
  PLATFORM_TRANSCRIPT_ENTITY_PATTERN,
  PLATFORM_TRANSCRIPT_LANGUAGE_PATTERN,
  PLATFORM_TRANSCRIPT_LANGUAGE_WARNING_PREFIX,
  PLATFORM_TRANSCRIPT_UNREAD_WARNING,
} from '../constants/platform-transcript.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type {
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentReadResult,
  PlatformContentRecord,
} from '../types/platform-content.types';
import type {
  PlatformCaptionList,
  PlatformCaptionTrack,
  PlatformTranscriptText,
} from '../types/platform-transcript.types';
import { blockedFromError, isBlocked } from './blocked.utility';

/** GET one caption file or caption list through the guarded, scanned path. A throw is a refusal, never a crash. */
export async function fetchCaptionText(
  ctx: PlatformContentContext,
  url: string,
  accept: string = PLATFORM_CONTENT_ACCEPT_CAPTIONS,
): Promise<string | PlatformContentBlocked> {
  try {
    const fetched = await ctx.fetchPublic(url, { accept });
    return isBlocked(fetched) ? fetched : fetched.text;
  } catch (error) {
    return blockedFromError(error, 'The caption file');
  }
}

function rankOf(track: PlatformCaptionTrack): number {
  const english = track.language?.toLowerCase().startsWith('en') === true;
  return (track.automatic === true ? 4 : 0) + (track.original === true ? 0 : 2) + (english ? 0 : 1);
}

/** Written by a person before automatic, then the spoken language, then English, then the platform's order. */
export function pickCaptionTrack(
  tracks: readonly PlatformCaptionTrack[],
): PlatformCaptionTrack | undefined {
  return [...tracks].sort((a, b) => rankOf(a) - rankOf(b))[0];
}

/** A WebVTT or SRT body as sentence-sized transcript lines, each with the second it starts at. */
export function transcriptLinesOf(body: string): PlatformTranscriptText {
  const cues = parseTimedText(body);
  const segments = transcriptSegments(cues);
  const lines = segments.slice(0, PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES).map((segment) => ({
    t: segment.startSec,
    text: segment.text.replaceAll(
      PLATFORM_TRANSCRIPT_ENTITY_PATTERN,
      (entity) => PLATFORM_HTML_ENTITIES.get(entity) ?? entity,
    ),
  }));
  const cut =
    body.length > TRANSCRIPT_MAX_INPUT_CHARS ||
    cues.length >= TRANSCRIPT_MAX_CUES ||
    segments.length > PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES;
  return { lines, cut };
}

function notesOf(track: PlatformCaptionTrack, cut: boolean): string[] {
  const language = track.language ?? '';
  return [
    ...(PLATFORM_TRANSCRIPT_LANGUAGE_PATTERN.test(language)
      ? [`${PLATFORM_TRANSCRIPT_LANGUAGE_WARNING_PREFIX}${language}`]
      : []),
    ...(track.automatic === true ? [PLATFORM_TRANSCRIPT_AUTOMATIC_WARNING] : []),
    ...(cut || track.partial === true ? [PLATFORM_TRANSCRIPT_CUT_WARNING] : []),
  ];
}

/**
 * Captions that cannot be read leave the record as it was, with a warning that says so. A scan refusal ends the
 * whole read (rule 73, never softened). When the read's own deadline ran out the scanner could not answer, so that
 * is not a verdict on the bytes: they are dropped unread and the record stays.
 */
function withoutTranscript(
  ctx: PlatformContentContext,
  record: PlatformContentRecord,
  refusal: PlatformContentBlocked,
): PlatformContentReadResult {
  return refusal.reason === PlatformContentBlockedReason.SCAN_REFUSED && !ctx.signal.aborted
    ? refusal
    : { ...record, warnings: [...record.warnings, PLATFORM_TRANSCRIPT_UNREAD_WARNING] };
}

async function listSafely(
  findTracks: () => Promise<PlatformCaptionList>,
): Promise<PlatformCaptionList> {
  try {
    return await findTracks();
  } catch (error) {
    return blockedFromError(error, 'The caption list');
  }
}

/** The record with the transcript of one published caption track, when the platform has one. */
export async function addTranscript(
  ctx: PlatformContentContext,
  record: PlatformContentRecord,
  findTracks: () => Promise<PlatformCaptionList>,
): Promise<PlatformContentReadResult> {
  const found = await listSafely(findTracks);
  if (isBlocked(found)) {
    return withoutTranscript(ctx, record, found);
  }
  const track = pickCaptionTrack(found);
  if (track === undefined) {
    return record;
  }
  const body = await fetchCaptionText(ctx, track.url);
  if (typeof body !== 'string') {
    return withoutTranscript(ctx, record, body);
  }
  const { lines, cut } = transcriptLinesOf(body);
  return lines.length === 0
    ? { ...record, warnings: [...record.warnings, PLATFORM_TRANSCRIPT_UNREAD_WARNING] }
    : { ...record, transcript: lines, warnings: [...record.warnings, ...notesOf(track, cut)] };
}
