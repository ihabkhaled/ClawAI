import { TranscriptContent } from '../../../common/enums';
import {
  TRANSCRIPT_BRACKET_TIME_MARK,
  TRANSCRIPT_CLOCK_RUN_MIN,
  TRANSCRIPT_CLOCK_STAMP,
  TRANSCRIPT_DIGIT,
  TRANSCRIPT_LETTER,
  TRANSCRIPT_SOUND_TAG,
  TRANSCRIPT_TOKEN_SEPARATOR,
} from '../constants/transcript-speech.constants';

export function transcriptContent(text: string): TranscriptContent {
  const spoken = spokenPart(text);
  if (TRANSCRIPT_LETTER.test(spoken)) {
    return TranscriptContent.WORDS;
  }
  return TRANSCRIPT_DIGIT.test(spoken) ? TranscriptContent.NUMBERS : TranscriptContent.NOTHING;
}

/** Bracketed time marks and sound tags set aside: what the answer claims was said. */
function spokenPart(text: string): string {
  return text.replace(TRANSCRIPT_BRACKET_TIME_MARK, ' ').replace(TRANSCRIPT_SOUND_TAG, ' ');
}

/** Nothing but two or more clock stamps: invented, however loud the track is. */
function isClockRun(text: string): boolean {
  const tokens = spokenPart(text)
    .split(TRANSCRIPT_TOKEN_SEPARATOR)
    .filter((token) => token.length > 0);
  return (
    tokens.length >= TRANSCRIPT_CLOCK_RUN_MIN &&
    tokens.every((token) => TRANSCRIPT_CLOCK_STAMP.test(token))
  );
}

/**
 * True when the answer must be read as "no speech". `peakDb` is asked for only when the text alone
 * cannot say (digits) and compared with `faintPeakDb`; null means unmeasured, and the digits are then kept.
 */
export async function isNoSpeechTranscript(
  text: string,
  faintPeakDb: number,
  peakDb: () => Promise<number | null>,
): Promise<boolean> {
  const content = transcriptContent(text);
  if (content !== TranscriptContent.NUMBERS) {
    return content === TranscriptContent.NOTHING;
  }
  if (isClockRun(text)) {
    return true;
  }
  const peak = await peakDb();
  return peak !== null && peak < faintPeakDb;
}
