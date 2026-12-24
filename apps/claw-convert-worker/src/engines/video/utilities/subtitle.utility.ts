import { MIN_CUT_CUE_MS, SUBTITLE_MARKUP, VTT_ENTITIES } from '../constants/video.constants';
import type { SubtitleCue } from '../types/video.types';

/** One timestamp, `[hh:]mm:ss,mmm`, read by splitting: no backtracking pattern on user text. */
function stampMs(value: string): number | null {
  const parts = value.split(/[:.,]/u);
  if (parts.length < 3 || parts.length > 4 || !parts.every((part) => /^\d{1,3}$/u.test(part))) {
    return null;
  }
  const numbers = parts.map(Number);
  const [millis = 0, seconds = 0, minutes = 0, hours = 0] = numbers.reverse();
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

/** `start --> end`, with any cue settings after the end ignored. */
function timing(line: string): { startMs: number; endMs: number } | null {
  const [start, arrow, end] = line.trim().split(/\s+/u);
  if (arrow !== '-->') {
    return null;
  }
  const startMs = stampMs(start ?? '');
  const endMs = stampMs(end ?? '');
  return startMs === null || endMs === null || endMs <= startMs ? null : { startMs, endMs };
}

/** Only the words and times survive. */
function plainText(lines: readonly string[], isVtt: boolean): string {
  return lines
    .map((line) => {
      const words = line.replaceAll(SUBTITLE_MARKUP, '');
      const read = isVtt
        ? words.replaceAll(/&[a-z]{2,4};/gu, (name) => VTT_ENTITIES.get(name) ?? name)
        : words;
      return read.replaceAll(/-{2,}>/gu, '->').trim();
    })
    .filter((line) => line !== '')
    .join('\n');
}

/**
 * Reads SRT or WebVTT cues. Anything that is not a timed cue is ignored. Stops one cue past
 * `maxCues`, which is enough for the caller to refuse with the number.
 */
export function parseCues(content: string, maxCues: number): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const text = content.replace(/^\uFEFF/u, '');
  const isVtt = text.startsWith('WEBVTT');
  const blocks = text.replaceAll(/\r\n?/gu, '\n').split(/\n{2,}/u);
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((line) => line.includes('-->'));
    const times = at === -1 ? null : timing(lines.at(at) ?? '');
    const words = times ? plainText(lines.slice(at + 1), isVtt) : '';
    if (times && words !== '') {
      cues.push({ ...times, text: words });
    }
    if (cues.length > maxCues) {
      break;
    }
  }
  return cues;
}

function stamp(ms: number, decimal: string): string {
  const pad = (value: number, width: number): string => String(value).padStart(width, '0');
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor(ms / 60_000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${decimal}${pad(ms % 1000, 3)}`;
}

export function writeSrt(cues: readonly SubtitleCue[]): string {
  return cues
    .map(
      (cue, index) =>
        `${String(index + 1)}\n${stamp(cue.startMs, ',')} --> ${stamp(cue.endMs, ',')}\n${cue.text}\n`,
    )
    .join('\n');
}

function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function writeVtt(cues: readonly SubtitleCue[]): string {
  const body = cues.map(
    (cue) => `${stamp(cue.startMs, '.')} --> ${stamp(cue.endMs, '.')}\n${escaped(cue.text)}\n`,
  );
  return `WEBVTT\n\n${body.join('\n')}`;
}

/** Keeps the cues inside a trimmed part and moves them to its start; a sliver would only flash. */
export function shiftCues(
  cues: readonly SubtitleCue[],
  startMs: number,
  endMs: number,
): SubtitleCue[] {
  return cues
    .filter((cue) => {
      const shownMs = Math.min(endMs, cue.endMs) - Math.max(startMs, cue.startMs);
      return shownMs >= Math.min(cue.endMs - cue.startMs, MIN_CUT_CUE_MS);
    })
    .map((cue) => ({
      startMs: Math.max(0, cue.startMs - startMs),
      endMs: Math.min(endMs, cue.endMs) - startMs,
      text: cue.text,
    }));
}
