import type { CaptionCue } from '../types/video-project-captions.types';

function splitLine(line: string, maxChars: number): string[] {
  const words = line
    .trim()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  const chunks: string[] = [];
  let current = '';
  const flush = (): void => {
    if (current !== '') chunks.push(current);
    current = '';
  };
  for (const word of words) {
    const letters = [...word];
    if (letters.length > maxChars) {
      // A word with no spaces (Chinese, Japanese): cut by code point so no letter is split.
      flush();
      for (let at = 0; at < letters.length; at += maxChars) {
        chunks.push(letters.slice(at, at + maxChars).join(''));
      }
    } else if ([...current].length + letters.length + (current === '' ? 0 : 1) > maxChars) {
      flush();
      current = word;
    } else {
      current = current === '' ? word : `${current} ${word}`;
    }
  }
  flush();
  return chunks;
}

/**
 * Captions from OUR OWN script, never from the vendor: each sentence is cut to lines of at most `maxChars`
 * letters, and the time of the whole voice is shared by letters. Cues never overlap and the last one ends with the
 * voice. At most `maxCues` cues are returned (the engine's own cap); a longer script is cut, never squeezed.
 */
export function buildCaptions(
  lines: readonly string[],
  totalMs: number,
  maxChars: number,
  maxCues: number,
): CaptionCue[] {
  const chunks = lines.flatMap((line) => splitLine(line, maxChars)).slice(0, maxCues);
  const letters = chunks.reduce((sum, chunk) => sum + [...chunk].length, 0);
  if (chunks.length === 0 || letters === 0 || totalMs <= 0) return [];
  const cues: CaptionCue[] = [];
  let used = 0;
  let cursor = 0;
  for (const [index, text] of chunks.entries()) {
    used += [...text].length;
    const isLast = index === chunks.length - 1;
    const end = isLast ? totalMs : Math.max(cursor + 1, Math.round((used / letters) * totalMs));
    cues.push({ startMs: cursor, endMs: Math.min(totalMs, Math.max(end, cursor + 1)), text });
    cursor = cues.at(-1)?.endMs ?? cursor;
  }
  return cues;
}

function stamp(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(hours)}:${two(minutes)}:${two(seconds)}.${String(rest).padStart(3, '0')}`;
}

function cueText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** The same cues as a WebVTT track for the card's <track>. */
export function toWebVtt(cues: readonly CaptionCue[]): string {
  const body = cues
    .map(
      (cue, index) =>
        `${String(index + 1)}\n${stamp(cue.startMs)} --> ${stamp(cue.endMs)}\n${cueText(cue.text)}`,
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}
