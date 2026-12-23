/* eslint-disable security/detect-object-injection -- indexes into our own arrays */
import { FileFormat } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import { CUE_TAG } from '../constants/niche.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { Cue, NicheBuild, NicheSettingValues, ShiftedCues } from '../types/niche.types';
import { assertCount, cleanText, decodeText } from './text.utility';

/** `[hh:]mm:ss,mmm` to milliseconds, or null. */
function timeMs(value: string): number | null {
  // eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions
  const match = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/u.exec(value);
  if (match === null) {
    return null;
  }
  const [, hours = '0', minutes = '0', seconds = '0', millis = '0'] = match;
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(millis);
}

function stamp(ms: number, separator: string): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const seconds = Math.floor(ms / 1000);
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return `${clock.map((part) => pad(part)).join(':')}${separator}${pad(ms % 1000, 3)}`;
}

/**
 * No markup, no arrow and no blank line inside a cue: each would break or inject into the file. Only
 * real tags go: "if x < 5 and y > 3" and "a <b and c> d" are words someone says.
 */
export function cueText(value: string): string {
  return cleanText(value)
    .replaceAll(CUE_TAG, '')
    .replaceAll('-->', '→')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** Start and end of a `from --> to` line, or null when it is not one. */
function timingOf(line: string): Pick<Cue, 'startMs' | 'endMs'> | null {
  const [from = '', rest] = line.split('-->', 2);
  const startMs = timeMs(from.trim());
  const endMs = timeMs((rest ?? '').trim().split(/\s/u)[0] ?? '');
  return startMs === null || endMs === null ? null : { startMs, endMs };
}

/** Where the text above a timing line ends: before the cue's number, or a name after a blank line. */
function textEnd(lines: readonly string[], timing: number): number {
  const above = lines[timing - 1]?.trim() ?? '';
  const isName = lines[timing - 2]?.trim() === '' && above !== '';
  return /^\d{1,9}$/u.test(above) || isName ? timing - 1 : timing;
}

/**
 * The cues of one block. Files made by hand separate cues with a line of spaces, or with nothing, so
 * every timing line starts a cue; two cues are never joined into one.
 */
function blockCues(lines: readonly string[]): Cue[] {
  const timings = lines.flatMap((line, at) => {
    const timing = line.includes('-->') ? timingOf(line) : null;
    return timing === null ? [] : [{ ...timing, at }];
  });
  const first = timings[0]?.at ?? lines.length;
  const before = lines.slice(0, first).filter((line) => line.trim().length > 0);
  if (before.length > 1 || timings.some((cue) => cue.endMs <= cue.startMs)) {
    throw NicheError.corrupt(NicheReason.INVALID_FILE);
  }
  return timings.map(({ startMs, endMs, at }, index) => {
    const next = timings[index + 1]?.at;
    const end = next === undefined ? lines.length : textEnd(lines, next);
    return { startMs, endMs, text: cueText(lines.slice(at + 1, end).join('\n')) };
  });
}

export function parseSubtitles(source: string, maxCues: number): Cue[] {
  const blocks = cleanText(source).split(/\n{2,}/u);
  const cues: Cue[] = [];
  for (const [index, block] of blocks.entries()) {
    const lines = block.split('\n');
    const first = block.trimStart().split('\n', 1)[0] ?? '';
    const isHeader = index === 0 && first.startsWith('WEBVTT');
    if (first === '' || isHeader || /^(?:NOTE|STYLE|REGION)\b/u.test(first)) {
      continue;
    }
    const found = blockCues(lines);
    if (found.length === 0) {
      throw NicheError.corrupt(NicheReason.INVALID_FILE);
    }
    assertCount(cues.length + found.length, maxCues);
    cues.push(...found);
  }
  if (cues.length === 0) {
    throw NicheError.corrupt(NicheReason.EMPTY);
  }
  return cues;
}

export function serialiseSubtitles(cues: readonly Cue[], format: FileFormat): Buffer {
  const vtt = format === FileFormat.VTT;
  const separator = vtt ? '.' : ',';
  const body = cues
    .map((cue, index) => {
      const timing = `${stamp(cue.startMs, separator)} --> ${stamp(cue.endMs, separator)}`;
      const text = cueText(cue.text);
      const escaped = vtt ? text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') : text;
      return `${vtt ? '' : `${String(index + 1)}\n`}${timing}\n${escaped}\n`;
    })
    .join('\n');
  return Buffer.from(vtt ? `WEBVTT\n\n${body}` : body, 'utf8');
}

/** Cue order, start before end, and a strict re-read of the bytes before they are delivered. */
export function buildSubtitles(
  cues: readonly Cue[],
  format: FileFormat,
  maxCues: number,
): NicheBuild {
  assertCount(cues.length, maxCues);
  let previous = 0;
  for (const cue of cues) {
    if (cue.endMs <= cue.startMs || cue.startMs < previous || cueText(cue.text) === '') {
      throw NicheError.failed(NicheReason.INVALID_SPEC);
    }
    previous = cue.startMs;
  }
  const bytes = serialiseSubtitles(cues, format);
  if (parseSubtitles(bytes.toString('utf8'), maxCues).length !== cues.length) {
    throw NicheError.verify('cueCount');
  }
  return { bytes };
}

/** VTT writes `&` and `<` as entities; read them back as the characters. */
function plainCueText(text: string): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

/** SRT and VTT to each other: every cue and its times are kept; cues are put in time order. */
export function convertCues(source: Buffer, output: FileFormat, maxCues: number): NicheBuild {
  const cues = parseSubtitles(decodeText(source), maxCues)
    .map((cue) => ({ ...cue, text: plainCueText(cue.text) }))
    .filter((cue) => cue.text !== '')
    .sort((left, right) => left.startMs - right.startMs);
  if (cues.length === 0) {
    throw NicheError.corrupt(NicheReason.EMPTY);
  }
  return buildSubtitles(cues, output, maxCues);
}

export function subtitlesToText(source: Buffer, maxCues: number): NicheBuild {
  const text = parseSubtitles(decodeText(source), maxCues)
    .map((cue) => plainCueText(cue.text))
    .filter((line) => line.length > 0)
    .join('\n');
  if (text === '') {
    throw NicheError.corrupt(NicheReason.EMPTY);
  }
  return { bytes: Buffer.from(`${text}\n`, 'utf8') };
}

/** "Subtitles are 2 seconds late": times move, text does not. A cue is never silently lost. */
export function shiftCues(cues: readonly Cue[], offsetMs: number): ShiftedCues {
  let clamped = false;
  const moved = cues.map((cue) => {
    if (cue.endMs + offsetMs <= 0) {
      throw NicheError.failed(NicheReason.SHIFT_LOSES_CUES);
    }
    clamped ||= cue.startMs + offsetMs < 0;
    return {
      startMs: Math.max(0, cue.startMs + offsetMs),
      endMs: cue.endMs + offsetMs,
      text: cue.text,
    };
  });
  return { cues: moved, clamped };
}

/** Translation changes text only; times are kept by position and the count must match. */
export function withTranslatedTexts(cues: readonly Cue[], texts: readonly string[]): Cue[] {
  if (texts.length !== cues.length) {
    throw NicheError.failed(NicheReason.CUE_COUNT_CHANGED);
  }
  return cues.map((cue, index) => ({ ...cue, text: texts[index] ?? '' }));
}

/** Wraps at word boundaries; text without spaces (Chinese, Japanese, Thai) is cut by length. */
export function wrapCueText(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/u).filter((part) => part.length > 0)) {
    const joined = line === '' ? word : `${line} ${word}`;
    if ([...joined].length <= width) {
      line = joined;
      continue;
    }
    if (line !== '') {
      lines.push(line);
    }
    const chars = [...word];
    let start = 0;
    while (chars.length - start > width) {
      lines.push(chars.slice(start, start + width).join(''));
      start += width;
    }
    line = chars.slice(start).join('');
  }
  return line === '' ? lines : [...lines, line];
}

function splitSegment(segment: Cue, values: NicheSettingValues): Cue[] {
  const lines = wrapCueText(cueText(segment.text), values.cueLineChars);
  const duration = segment.endMs - segment.startMs;
  const byTime = Math.min(lines.length, Math.ceil(duration / values.cueMaxMs));
  const count = Math.max(Math.ceil(lines.length / values.cueLines), byTime, 1);
  const perCue = Math.max(Math.ceil(lines.length / count), 1);
  const at = (used: number): number =>
    segment.startMs + Math.round((duration * Math.min(used, lines.length)) / lines.length);
  const cues: Cue[] = [];
  for (let index = 0; index < lines.length; index += perCue) {
    const chunk = lines.slice(index, index + perCue);
    const startMs = at(index);
    const endMs = Math.min(at(index + chunk.length), startMs + values.cueMaxMs);
    cues.push({ startMs, endMs, text: chunk.join('\n') });
  }
  return cues;
}

/**
 * Cues from stored transcript segments, never from model memory. One segment spanning a clip
 * longer than a cue means there are no real times; a truncated transcript is refused, not cut.
 */
export function cuesFromSegments(
  segments: readonly Cue[],
  values: NicheSettingValues,
  truncated = false,
): Cue[] {
  if (truncated) {
    throw NicheError.limit(segments.length, segments.length + 1, LimitUnit.ITEMS);
  }
  const [only] = segments;
  const untimed = segments.length === 1 && only && only.endMs - only.startMs > values.cueMaxMs;
  if (only === undefined || untimed) {
    throw NicheError.failed(NicheReason.TIMING_UNAVAILABLE);
  }
  const cues = segments.flatMap((segment) => splitSegment(segment, values));
  assertCount(cues.length, values.maxCues);
  return cues;
}
