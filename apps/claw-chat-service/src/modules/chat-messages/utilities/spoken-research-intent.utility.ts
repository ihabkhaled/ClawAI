import {
  RESEARCH_ATTACHMENT_DIGEST_MAX_CHARS,
  RESEARCH_ATTACHMENT_DIGEST_PER_FILE_CHARS,
} from '../constants/attachment-modality.constants';
import { AUDIO_TRANSCRIPTION_PLACEHOLDER_PREFIX } from '../constants/voice-note.constants';
import type { FileContentResponse } from '../types/context.types';
import { isTrivialUserText } from './attachment-only-turn.utility';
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

/**
 * What the user SAID, to research when they typed nothing (a voice note or recording is the question). Built from
 * the transcript the model is given (TRANSCRIPT delivery), in any language, so the search sees the same request the
 * model hears. Null when no recording has a transcript yet: the caller then says research could not run.
 */
export function spokenResearchIntent(files: readonly FileContentResponse[]): string | null {
  const spoken = files
    .map((file) => spokenTextOf(file).replaceAll(/\s+/g, ' ').trim())
    .filter((text) => text.length > 0)
    .map((text) => text.slice(0, RESEARCH_ATTACHMENT_DIGEST_PER_FILE_CHARS * 2))
    .join('\n')
    .slice(0, RESEARCH_ATTACHMENT_DIGEST_MAX_CHARS)
    .trim();
  return isTrivialUserText(spoken) ? null : spoken;
}
