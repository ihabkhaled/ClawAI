import {
  CAPTION_MAX_TRACKS_PER_RUN,
  CAPTION_PAGE_TEXT_MAX_CHARS,
  CAPTION_PHASE_DEADLINE_MS,
  CAPTION_SNIPPET_HEADING,
  TRANSCRIPT_MIN_SEGMENTS,
} from '../../../common/constants/media-research.constants';
import { EVIDENCE_FETCH_CONCURRENCY } from '../../../common/constants/evidence.constants';
import { captionTrackOf, isRefusedCaptionUrl } from './caption-tracks.utility';
import { traceEntry } from './evidence-builder.utility';
import { hostLaneKey, runFetchBatch } from './fetch-batch.utility';
import { parseTimedText, timedTranscript, transcriptSegments } from './transcript.utility';
import type { AttachCaptionsInput, CaptionTrack } from '../types/media-frontier.types';
import type { EvidenceItem } from '../types/evidence-bundle.types';

type PageTrack = { page: EvidenceItem; track: CaptionTrack };

/**
 * Captions first (plan B6): for at most two read pages that publish their own
 * caption file, the timed transcript joins the page's text. Bounded by one phase
 * deadline; a refusal (robots.txt, SSRF, anything) leaves the page as it was and
 * is traced. No speech-to-text: research never downloads media.
 */
export async function attachCaptions(input: AttachCaptionsInput): Promise<void> {
  const found = input.pages
    .flatMap((page): PageTrack[] => {
      const html = input.rawByUrl.get(page.url);
      const track = html === undefined ? null : captionTrackOf(html, page.url, input.languages);
      return track === null ? [] : [{ page, track }];
    })
    .slice(0, CAPTION_MAX_TRACKS_PER_RUN);
  if (found.length === 0) {
    return;
  }
  const outcomes = await runFetchBatch(found, {
    urlOf: ({ track }) => track.url,
    worker: ({ track }) => input.fetchTrack(track.url),
    concurrency: EVIDENCE_FETCH_CONCURRENCY,
    deadlineMs: Math.min(CAPTION_PHASE_DEADLINE_MS, input.deadlineMs ?? CAPTION_PHASE_DEADLINE_MS),
  });
  for (const outcome of outcomes) {
    const entry = found[outcome.index];
    if (entry === undefined) {
      continue;
    }
    const added =
      outcome.status === 'OK' && outcome.value !== undefined && addTranscript(entry, outcome.value);
    input.trace.push(
      traceEntry(
        'media.captions',
        added ? 'ok' : 'warning',
        null,
        added
          ? `${hostLaneKey(entry.page.url)}: captions read`
          : `${hostLaneKey(entry.page.url)}: captions not read (${outcome.error ?? outcome.status})`,
      ),
    );
    if (added) {
      input.toolsUsed.push('media:captions');
    }
  }
}

function addTranscript(
  { page, track }: PageTrack,
  fetched: { content: string; finalUrl: string },
): boolean {
  // The track address was checked before the fetch; a redirect must not undo that.
  if (isRefusedCaptionUrl(fetched.finalUrl)) {
    return false;
  }
  const segments = transcriptSegments(parseTimedText(fetched.content));
  const { text, used } = timedTranscript(segments);
  if (used.length < TRANSCRIPT_MIN_SEGMENTS) {
    return false;
  }
  page.snippet = `${page.snippet.slice(0, CAPTION_PAGE_TEXT_MAX_CHARS)}\n\n${CAPTION_SNIPPET_HEADING}\n${text}`;
  page.media = {
    kind: 'captions',
    language: track.language,
    host: hostLaneKey(fetched.finalUrl),
    segments: used,
  };
  return true;
}
