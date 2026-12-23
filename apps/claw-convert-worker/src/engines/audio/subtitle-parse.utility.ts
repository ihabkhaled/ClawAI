import { FileFormat } from '@claw/shared-types';

import {
  MAX_CUE_SEC,
  MAX_STAMP_LENGTH,
  MS_DIGITS,
  MS_PER_SECOND,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
} from './audio.constants';
import type { SubtitleCue, TimedLine } from './audio.types';
import { segmentsSchema } from './subtitle.schema';
import { readCueText } from './subtitle-text.utility';

function digits(value: string, maxLength: number): boolean {
  return value.length > 0 && value.length <= maxLength && /^\d+$/u.test(value);
}

/** `12:34`, `1:02:03`, `00:00:01,500`, in seconds. */
export function parseClock(value: string): number | null {
  const [clock = '', fraction = '0', ...extra] = value.trim().split(/[,.]/u);
  const parts = clock.split(':');
  const seconds = parts.at(-1) ?? '';
  const minutes = parts.at(-2) ?? '';
  const hours = parts.length === 3 ? (parts[0] ?? '') : '0';
  const valid =
    extra.length === 0 &&
    (parts.length === 2 || parts.length === 3) &&
    digits(hours, 2) &&
    digits(minutes, 3) &&
    digits(seconds, 2) &&
    seconds.length === 2 &&
    Number(seconds) < SECONDS_PER_MINUTE &&
    digits(fraction, MS_DIGITS);
  return valid
    ? Number(hours) * SECONDS_PER_HOUR +
        Number(minutes) * SECONDS_PER_MINUTE +
        Number(seconds) +
        Number(fraction.padEnd(MS_DIGITS, '0')) / MS_PER_SECOND
    : null;
}

/** A transcript line: `[mm:ss] text` or `[mm:ss - mm:ss] text`. Null when it is not one. */
function timedLine(line: string): TimedLine | null {
  const close = line.indexOf(']');
  if (!line.startsWith('[') || close < 0 || close > MAX_STAMP_LENGTH) {
    return null;
  }
  const [from = '', to] = line.slice(1, close).split(/[-–]/u);
  const startSec = parseClock(from);
  const endSec = to === undefined ? null : parseClock(to);
  return startSec === null ? null : { startSec, endSec, text: line.slice(close + 1).trim() };
}

/** One block: an optional number or id, a `-->` line, then the text. Null when the time is broken. */
function fromBlock(lines: readonly string[], at: number): TimedLine | null {
  const [from = '', to = ''] = (lines.at(at) ?? '').split('-->');
  const startSec = parseClock(from);
  // Cue settings (`align:start`) may follow the end time.
  const [end = '', ...placing] = to.trim().split(/\s+/u);
  const endSec = parseClock(end);
  return startSec === null || endSec === null
    ? null
    : { startSec, endSec, text: lines.slice(at + 1).join('\n'), isReduced: placing.length > 0 };
}

function fromBlocks(text: string): TimedLine[] | null {
  const cues: TimedLine[] = [];
  let lines: string[] = [];
  for (const line of [...text.split('\n'), '']) {
    if (line.trim() !== '') {
      lines.push(line);
      continue;
    }
    const at = lines.findIndex((candidate) => candidate.includes('-->'));
    if (at >= 0) {
      const cue = fromBlock(lines, at);
      if (cue === null) {
        return null;
      }
      cues.push(cue);
    }
    lines = [];
  }
  return cues;
}

/** Null when the first line carries no time: an untimed transcript cannot become subtitles. */
function timedLines(text: string): TimedLine[] | null {
  const open: TimedLine[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    const timed = timedLine(trimmed);
    if (timed !== null) {
      open.push(timed);
      continue;
    }
    const previous = open.at(-1);
    if (previous === undefined) {
      return null;
    }
    // Appended only: a trim here would copy the whole text for every line. `cleanText` drops blank lines.
    previous.text += `\n${trimmed}`;
  }
  return open;
}

function fromSegments(text: string): TimedLine[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = segmentsSchema.safeParse(raw);
  return parsed.success
    ? parsed.data.map((part) => ({ startSec: part.start, endSec: part.end, text: part.text }))
    : null;
}

/** Text a cue may carry: no blank line (it would end the cue) and no arrow (it would start one). */
function cleanText(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replaceAll('-->', '->')
        .replaceAll(/\p{Cc}/gu, ' ')
        .trim(),
    )
    .filter((line) => line !== '')
    .join('\n');
}

function rawCues(text: string, format: FileFormat): TimedLine[] | null {
  if (format === FileFormat.JSON) {
    return fromSegments(text);
  }
  return format === FileFormat.TXT ? timedLines(text) : fromBlocks(text);
}

/**
 * A transcript line with no end stays until the next one starts, or `lastCueSec` when nothing
 * follows. A cue that ends where it starts would never show: it stays `lastCueSec`, or less when the
 * next one is sooner.
 */
function withEnd(cue: TimedLine, next: TimedLine | undefined, lastCueSec: number): SubtitleCue {
  const { startSec, endSec } = cue;
  if (endSec !== null && endSec !== startSec) {
    return { ...cue, endSec };
  }
  const nextSec = next !== undefined && next.startSec > startSec ? next.startSec : null;
  const shown = startSec + lastCueSec;
  return { ...cue, endSec: Math.min(nextSec ?? shown, endSec === null ? MAX_CUE_SEC : shown) };
}

/**
 * The cues of a transcript or subtitle file, in time order, or null when it has no usable timing
 * or holds an impossible one.
 */
export function parseCues(
  text: string,
  format: FileFormat,
  lastCueSec: number,
): SubtitleCue[] | null {
  const lines = rawCues(text.replaceAll(/\r\n?/gu, '\n'), format);
  if (lines === null) {
    return null;
  }
  // Every reader above made its own array, so sorting it in place changes nothing else.
  lines.sort((left, right) => left.startSec - right.startSec);
  const cues = lines.map((line, index) => withEnd(line, lines.at(index + 1), lastCueSec));
  const possible = cues.every(
    (cue) => cue.startSec >= 0 && cue.endSec > cue.startSec && cue.endSec <= MAX_CUE_SEC,
  );
  if (!possible) {
    return null;
  }
  const kept = cues
    .map((cue) => {
      const words = readCueText(cue.text, format);
      const isReduced = cue.isReduced === true || words.isReduced;
      return { ...cue, text: cleanText(words.text), isReduced };
    })
    .filter((cue) => cue.text !== '');
  return kept.length > 0 ? kept : null;
}
