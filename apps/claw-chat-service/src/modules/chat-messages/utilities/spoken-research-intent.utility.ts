import {
  RESEARCH_ATTACHMENT_DIGEST_MAX_CHARS,
  RESEARCH_ATTACHMENT_DIGEST_PER_FILE_CHARS,
} from '../constants/attachment-modality.constants';
import {
  AUDIO_TRANSCRIPTION_PLACEHOLDER_PREFIX,
  SPOKEN_HOST_LIKE_PATTERN,
} from '../constants/voice-note.constants';
import type { FileContentResponse } from '../types/context.types';
import { isTrivialUserText } from './attachment-only-turn.utility';
import { addressesInText } from './research-url-provenance.utility';
import { hasVideoDocument, videoTranscriptBody } from './video-context.utility';

/** The delivered words of one recording, or '' while it is a placeholder, failed or has no text. */
function spokenTextOf(file: FileContentResponse): string {
  const mime = file.mimeType.toLowerCase();
  if (mime.startsWith('video/')) {
    return hasVideoDocument(file) ? videoTranscriptBody(file.extractedText ?? '') : '';
  }
  if (!mime.startsWith('audio/') || file.ingestionStatus === 'FAILED') {
    return '';
  }
  const text = (file.extractedText ?? '').trim();
  return text.startsWith(AUDIO_TRANSCRIPTION_PLACEHOLDER_PREFIX) ? '' : text;
}

function namesAnAddress(word: string): boolean {
  return (
    word.includes('://') || SPOKEN_HOST_LIKE_PATTERN.test(word) || addressesInText(word).length > 0
  );
}

/**
 * The text without any word that is, or carries, a web address, so a recording can name a topic but never a place
 * to open. Whole words are dropped: the detector answers normalized addresses, which need not appear as written.
 * Line breaks stay, because they separate one recording from the next.
 */
function withoutAddresses(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .split(/\s+/)
        .filter((word) => !namesAnAddress(word))
        .join(' '),
    )
    .join('\n')
    .trim();
}

/**
 * What the user SAID, to research when they typed nothing (a voice note or recording is the question). Built from
 * the transcript the model is given (TRANSCRIPT delivery), in any language, so the search sees the same request the
 * model hears. Null when no recording has a transcript yet: the caller then says research could not run.
 *
 * A transcript is derived text, never an address the user typed: every web address is removed here, so it can never
 * become a link to open, a media link to transcribe or a crawl target (security review 2026-12-16).
 */
export function spokenResearchIntent(files: readonly FileContentResponse[]): string | null {
  const spoken = files
    .map((file) => spokenTextOf(file).replaceAll(/\s+/g, ' ').trim())
    .filter((text) => text.length > 0)
    .map((text) => text.slice(0, RESEARCH_ATTACHMENT_DIGEST_PER_FILE_CHARS * 2))
    .join('\n')
    .slice(0, RESEARCH_ATTACHMENT_DIGEST_MAX_CHARS)
    .trim();
  const topic = withoutAddresses(spoken);
  return isTrivialUserText(topic) ? null : topic;
}
