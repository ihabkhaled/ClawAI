import {
  CAPTION_TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_CUES,
  TRANSCRIPT_MAX_INPUT_CHARS,
  TRANSCRIPT_SEGMENT_MAX_CHARS,
  TRANSCRIPT_SENTENCE_END_PATTERN,
  TRANSCRIPT_TIME_PART_PATTERN,
  TRANSCRIPT_TIMING_ARROW,
} from '../../../common/constants/media-research.constants';
import { stripTags } from '../../../common/utilities/html-scan.utility';
import type { TimedCue, TranscriptSegment } from '../types/media-frontier.types';

/**
 * The cues of a WebVTT or SRT file: a timing line (`-->`) and the text lines
 * until a blank one. Lines are read once each (linear); rolling captions repeat
 * the previous line, so a repeated line is dropped.
 */
export function parseTimedText(body: string): TimedCue[] {
  const cues: TimedCue[] = [];
  let current: { startSec: number; lines: string[] } | null = null;
  let previousLine = '';
  const close = (): void => {
    const text = current?.lines.join(' ').trim() ?? '';
    if (current !== null && text.length > 0 && cues.length < TRANSCRIPT_MAX_CUES) {
      cues.push({ startSec: current.startSec, text });
    }
    current = null;
  };
  for (const raw of body.slice(0, TRANSCRIPT_MAX_INPUT_CHARS).split('\n')) {
    const line = raw.trim();
    if (line.includes(TRANSCRIPT_TIMING_ARROW)) {
      close();
      const startSec = secondsOf(line);
      current = startSec === null ? null : { startSec, lines: [] };
    } else if (line.length === 0) {
      close();
    } else if (current !== null) {
      const text = stripTags(line, '').replaceAll(/\s+/gu, ' ').trim();
      if (text.length > 0 && text !== previousLine) {
        current.lines.push(text);
        previousLine = text;
      }
    }
  }
  close();
  return cues;
}

/** The start of a timing line, `00:01:02.500 --> …` or `01:02,500 --> …`, in whole seconds. */
function secondsOf(timingLine: string): number | null {
  const start = timingLine.slice(0, timingLine.indexOf(TRANSCRIPT_TIMING_ARROW)).trim();
  const whole = start.split(/[.,]/u)[0] ?? '';
  const parts = whole.split(':');
  const readable =
    parts.length >= 2 &&
    parts.length <= 3 &&
    parts.every((part) => TRANSCRIPT_TIME_PART_PATTERN.test(part));
  return readable ? parts.reduce((total, part) => total * 60 + Number(part), 0) : null;
}

function joined(segment: TranscriptSegment, cue: TimedCue): TranscriptSegment {
  return { startSec: segment.startSec, text: `${segment.text} ${cue.text}` };
}

/** Cues joined into sentence-sized segments, each keeping the second it starts at. */
export function transcriptSegments(cues: readonly TimedCue[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let open: TranscriptSegment | null = null;
  for (const cue of cues) {
    open = open === null ? { ...cue } : joined(open, cue);
    if (
      TRANSCRIPT_SENTENCE_END_PATTERN.test(open.text) ||
      open.text.length >= TRANSCRIPT_SEGMENT_MAX_CHARS
    ) {
      segments.push(open);
      open = null;
    }
  }
  return open === null ? segments : [...segments, open];
}

export function timeMarker(startSec: number): string {
  const hours = Math.floor(startSec / 3600);
  const minutes = Math.floor((startSec % 3600) / 60);
  const seconds = String(startSec % 60).padStart(2, '0');
  return hours === 0
    ? `[${String(minutes)}:${seconds}]`
    : `[${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}]`;
}

/** The segments as timed lines, cut at a segment boundary. */
export function timedTranscript(segments: readonly TranscriptSegment[]): {
  text: string;
  used: TranscriptSegment[];
} {
  const lines: string[] = [];
  let size = 0;
  for (const segment of segments) {
    const line = `${timeMarker(segment.startSec)} ${segment.text}`;
    if (size + line.length > CAPTION_TRANSCRIPT_MAX_CHARS) {
      break;
    }
    lines.push(line);
    size += line.length + 1;
  }
  return { text: lines.join('\n'), used: segments.slice(0, lines.length) };
}
