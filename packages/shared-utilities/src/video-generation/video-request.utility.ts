import {
  DECIMAL_DIGIT_BLOCK_STARTS,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
  VIDEO_COMPOUND_GAP_MAX_CHARS,
  VIDEO_NUMBER_MAX_DIGITS,
  VIDEO_READING_LANGUAGES,
  VIDEO_SHAPE_RATIO,
  VIDEO_SHAPES,
} from './video-request.constants';
import { VIDEO_RESOLUTION_WORD_HEIGHTS, VIDEO_SHAPE_WORDS } from './video-shape-words.constants';
import type {
  VideoFrameSize,
  VideoHeightFit,
  VideoLengthFit,
  VideoLengthLimits,
  VideoLengthUnitKind,
  VideoReadingLanguage,
  VideoRequestReading,
  VideoShape,
} from './video-request.types';

const LETTER_CLASS = '[\\p{L}\\p{M}\\p{N}]';
const COMPOUND_FILLER = /^[\s,&+]*(?:and|et|und|y|e|и|و|और|และ|和|と)?[\s,&+]*$/u;

interface UnitInfo {
  readonly kind: VideoLengthUnitKind | 'fixed';
  readonly implicitOne: boolean;
  readonly fixedSeconds: number;
}

interface LengthMatcher {
  readonly language: VideoReadingLanguage;
  readonly regex: RegExp;
  readonly units: ReadonlyMap<string, UnitInfo>;
  readonly numbers: ReadonlyMap<string, number>;
  readonly articles: ReadonlySet<string>;
}

interface LengthHit {
  readonly index: number;
  readonly end: number;
  readonly kind: VideoLengthUnitKind | 'fixed';
  readonly seconds: number;
}

function digitValue(codePoint: number): number | undefined {
  for (const start of DECIMAL_DIGIT_BLOCK_STARTS) {
    if (codePoint >= start && codePoint < start + 10) return codePoint - start;
  }
  return undefined;
}

// Zero-width, bidi and combining marks that carry no meaning for reading a length (a code point table, since a regex class of them is misleading).
const IGNORED_MARK_RANGES: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0x0640, 0x0640],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
];

function dropIgnoredMarks(text: string): string {
  return [...text]
    .filter((char) => {
      const codePoint = char.codePointAt(0) ?? 0;
      return !IGNORED_MARK_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);
    })
    .join('');
}

/** Folds a message to one comparable form: any digit script becomes 0-9, case, width and Arabic/Persian letter variants are unified. */
export function normalizeVideoReadingText(text: string): string {
  return dropIgnoredMarks(
    text
      .normalize('NFKC')
      .replaceAll(/\p{Nd}/gu, (char) => String(digitValue(char.codePointAt(0) ?? 0) ?? char))
      .replaceAll('\u066b', '.')
      .replaceAll('\u066c', '')
      .replaceAll('\u060c', ','),
  )
    .replaceAll(/[\u06cc\u0649]/gu, '\u064a')
    .replaceAll('\u06a9', '\u0643')
    .replaceAll(/[\u0623\u0625\u0622\u0671]/gu, '\u0627')
    .replaceAll('\u06c0', '\u0647')
    .toLowerCase();
}

function escapeRegex(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&').replaceAll(/\s+/gu, '\\s+');
}

function byLengthDesc(left: string, right: string): number {
  return right.length - left.length;
}

function buildLengthMatcher(language: VideoReadingLanguage): LengthMatcher {
  const units = new Map<string, UnitInfo>();
  const add = (words: readonly string[], kind: VideoLengthUnitKind): void => {
    for (const word of words) {
      const key = normalizeVideoReadingText(word);
      const implicit = language.implicitOne.some((one) => normalizeVideoReadingText(one) === key);
      units.set(key, { kind, implicitOne: implicit, fixedSeconds: 0 });
    }
  };
  add(language.seconds, 'second');
  add(language.minutes, 'minute');
  add(language.hours, 'hour');
  for (const [word, seconds] of Object.entries(language.fixedSeconds)) {
    units.set(normalizeVideoReadingText(word), {
      kind: 'fixed',
      implicitOne: true,
      fixedSeconds: seconds,
    });
  }
  const numbers = new Map<string, number>();
  for (const [word, value] of Object.entries(language.numberWords)) {
    numbers.set(normalizeVideoReadingText(word), value);
  }
  const left = language.leftBoundary ? `(?<!${LETTER_CLASS})` : '';
  const right = language.rightBoundary ? `(?!${LETTER_CLASS})` : '';
  const numberAlternatives = [
    `\\d{1,${VIDEO_NUMBER_MAX_DIGITS}}(?:[.,]\\d{1,3})?`,
    ...[...numbers.keys()].sort(byLengthDesc).map(escapeRegex),
  ].join('|');
  const unitAlternatives = [...units.keys()].sort(byLengthDesc).map(escapeRegex).join('|');
  // eslint-disable-next-line security/detect-non-literal-regexp -- every word is escaped through escapeRegex and the parts are our own language tables
  const regex = new RegExp(
    `${left}(?<![\\d])(?:(${numberAlternatives})[\\s\\-\u2010\u2013]*)?(${unitAlternatives})${right}`,
    'gu',
  );
  return {
    language,
    regex,
    units,
    numbers,
    articles: new Set(language.articles.map(normalizeVideoReadingText)),
  };
}

const LENGTH_MATCHERS: readonly LengthMatcher[] = VIDEO_READING_LANGUAGES.map(buildLengthMatcher);

function parseNumberToken(token: string): number | undefined {
  if (/^\d{1,3}[.,]\d{3}$/u.test(token)) return Number(token.replace(/[.,]/u, ''));
  if (/^\d/u.test(token)) {
    const value = Number(token.replace(',', '.'));
    return Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

function unitSeconds(kind: VideoLengthUnitKind): number {
  if (kind === 'hour') return SECONDS_PER_HOUR;
  return kind === 'minute' ? SECONDS_PER_MINUTE : 1;
}

/** The number a hit stands for: a bare unit means one when the language allows it, an article before seconds means nothing. */
function lengthValue(
  matcher: LengthMatcher,
  unit: UnitInfo,
  numberText: string | undefined,
): number | undefined {
  if (numberText === undefined) return unit.implicitOne ? 1 : undefined;
  if (matcher.articles.has(numberText) && unit.kind === 'second') return undefined;
  return parseNumberToken(numberText) ?? matcher.numbers.get(numberText);
}

function collectLengthHits(text: string): LengthHit[] {
  const hits: LengthHit[] = [];
  for (const matcher of LENGTH_MATCHERS) {
    for (const match of text.matchAll(matcher.regex)) {
      const numberText = match[1];
      const unitText = match[2];
      const unit = unitText === undefined ? undefined : matcher.units.get(unitText);
      if (unit === undefined) continue;
      const index = match.index;
      const end = index + match[0].length;
      if (unit.kind === 'fixed') {
        hits.push({ index, end, kind: 'fixed', seconds: unit.fixedSeconds });
        continue;
      }
      const value = lengthValue(matcher, unit, numberText);
      if (value === undefined || value <= 0) continue;
      hits.push({ index, end, kind: unit.kind, seconds: value * unitSeconds(unit.kind) });
    }
  }
  hits.sort((left, right) => left.index - right.index || right.end - left.end);
  const kept: LengthHit[] = [];
  for (const hit of hits) {
    const last = kept.at(-1);
    if (last === undefined || hit.index >= last.end) kept.push(hit);
  }
  return kept;
}

const UNIT_RANK: Readonly<Record<VideoLengthUnitKind | 'fixed', number>> = {
  hour: 3,
  minute: 2,
  second: 1,
  fixed: 0,
};

/**
 * The length a message asks for, in seconds, exactly as asked: never clamped, so a
 * request over the maximum is still reported. Reads digits of any script, number
 * words and unit words in all 13 app languages, "1 min 30 s" as 90 and "half a
 * minute" as 30. Undefined when the message names no length.
 */
export function readVideoLength(message: string): number | undefined {
  const text = normalizeVideoReadingText(message);
  const hits = collectLengthHits(text);
  const first = hits[0];
  if (first === undefined) return undefined;
  let total = first.seconds;
  let previous = first;
  for (const hit of hits.slice(1)) {
    const gap = text.slice(previous.end, hit.index);
    const joins =
      UNIT_RANK[previous.kind] > UNIT_RANK[hit.kind] &&
      hit.kind !== 'fixed' &&
      gap.length <= VIDEO_COMPOUND_GAP_MAX_CHARS &&
      COMPOUND_FILLER.test(gap);
    if (!joins) break;
    total += hit.seconds;
    previous = hit;
  }
  return Math.round(total);
}

interface ShapeHit {
  readonly index: number;
  readonly length: number;
  readonly shape: VideoShape;
}

function buildShapeRegex(shape: VideoShape): RegExp {
  const pieces: { core: string; piece: string }[] = [];
  // eslint-disable-next-line security/detect-object-injection -- shape is the closed VideoShape union, so it only names a row of our own table
  const { spaced, unspaced } = VIDEO_SHAPE_WORDS[shape];
  for (const raw of spaced) {
    const noLeft = raw.startsWith('~');
    const prefix = raw.endsWith('*');
    const core = normalizeVideoReadingText(raw.replace(/^~/u, '').replace(/\*$/u, ''));
    pieces.push({
      core,
      piece: `${noLeft ? '' : `(?<!${LETTER_CLASS})`}${escapeRegex(core)}${prefix ? '' : `(?!${LETTER_CLASS})`}`,
    });
  }
  for (const raw of unspaced) {
    const core = normalizeVideoReadingText(raw);
    pieces.push({ core, piece: escapeRegex(core) });
  }
  pieces.sort((left, right) => right.core.length - left.core.length);
  // eslint-disable-next-line security/detect-non-literal-regexp -- every word went through escapeRegex
  return new RegExp(pieces.map((entry) => entry.piece).join('|'), 'gu');
}

const SHAPE_REGEXES: ReadonlyMap<VideoShape, RegExp> = new Map(
  VIDEO_SHAPES.map((shape) => [shape, buildShapeRegex(shape)]),
);
const RATIO_REGEX = /(?<![\d:])(16|9|1)\s*[:/x\u00d7]\s*(9|16|1)(?![\d:])/gu;
const DIMENSIONS_REGEX = /(?<!\d)(\d{3,4})\s*[x\u00d7*]\s*(\d{3,4})(?!\d)/gu;
// eslint-disable-next-line security/detect-non-literal-regexp -- only the constant letter class is interpolated
const PIXEL_HEIGHT_REGEX = new RegExp(
  `(?<!${LETTER_CLASS})(\\d{3,4})\\s*p(?!${LETTER_CLASS})`,
  'gu',
);
// eslint-disable-next-line security/detect-non-literal-regexp -- the words come from our own table and go through escapeRegex
const RESOLUTION_WORD_REGEX = new RegExp(
  `(?<!${LETTER_CLASS})(${Object.keys(VIDEO_RESOLUTION_WORD_HEIGHTS)
    .sort(byLengthDesc)
    .map(escapeRegex)
    .join('|')})(?!${LETTER_CLASS})`,
  'gu',
);

function shapeOfDimensions(width: number, height: number): VideoShape {
  if (width > height) return '16:9';
  return width < height ? '9:16' : '1:1';
}

function shapeOfRatio(wide: string, tall: string): VideoShape | undefined {
  const key = `${wide}:${tall}`;
  return VIDEO_SHAPES.find((shape) => shape === key);
}

/** The shape a message asks for: reel, instagram story, tiktok, shorts, vertical = 9:16; youtube, landscape = 16:9; square = 1:1; or a ratio or WxH. The earliest clue wins, the longer on a tie ("youtube shorts" is 9:16). */
export function readVideoShape(message: string): VideoShape | undefined {
  const text = normalizeVideoReadingText(message);
  const hits: ShapeHit[] = [];
  for (const [shape, regex] of SHAPE_REGEXES) {
    for (const match of text.matchAll(regex)) {
      hits.push({ index: match.index, length: match[0].length, shape });
    }
  }
  for (const match of text.matchAll(RATIO_REGEX)) {
    const shape = shapeOfRatio(match[1] ?? '', match[2] ?? '');
    if (shape !== undefined) hits.push({ index: match.index, length: match[0].length, shape });
  }
  for (const match of text.matchAll(DIMENSIONS_REGEX)) {
    const shape = shapeOfDimensions(Number(match[1]), Number(match[2]));
    hits.push({ index: match.index, length: match[0].length, shape });
  }
  hits.sort((left, right) => left.index - right.index || right.length - left.length);
  return hits[0]?.shape;
}

/** The size a message asks for as the short side in pixels ("720p", "1080p", "1280x720", "4k", "full hd"), exactly as asked, even when no provider offers it. */
export function readVideoHeight(message: string): number | undefined {
  const text = normalizeVideoReadingText(message);
  const dimensions = [...text.matchAll(DIMENSIONS_REGEX)][0];
  if (dimensions !== undefined) return Math.min(Number(dimensions[1]), Number(dimensions[2]));
  const pixels = [...text.matchAll(PIXEL_HEIGHT_REGEX)][0];
  if (pixels !== undefined) return Number(pixels[1]);
  const word = [...text.matchAll(RESOLUTION_WORD_REGEX)][0]?.[1];
  return word === undefined
    ? undefined
    : VIDEO_RESOLUTION_WORD_HEIGHTS[word.replaceAll(/\s+/gu, ' ')];
}

/** Everything a message says about length, shape and size, never clamped; what it leaves unsaid is undefined so the admin defaults apply. */
export function readVideoRequest(message: string): VideoRequestReading {
  return {
    requestedSeconds: readVideoLength(message),
    shape: readVideoShape(message),
    requestedHeight: readVideoHeight(message),
  };
}

function lengthStatus(
  requestedSeconds: number,
  limits: VideoLengthLimits,
): VideoLengthFit['status'] {
  if (requestedSeconds > limits.maxSeconds) return 'over';
  return requestedSeconds < limits.minSeconds ? 'under' : 'within';
}

/** Compares an asked length with the admin limits. It never changes the number: an over-long ask has no usable length, and the caller says the longest one offered. */
export function fitVideoLength(
  requestedSeconds: number,
  limits: VideoLengthLimits,
): VideoLengthFit {
  const status = lengthStatus(requestedSeconds, limits);
  return {
    requestedSeconds,
    status,
    usableSeconds: status === 'within' ? requestedSeconds : undefined,
    shortestSeconds: limits.minSeconds,
    longestSeconds: limits.maxSeconds,
  };
}

/** Compares an asked size with the sizes the admin offers. An unoffered size has no usable height, and the caller says the largest one offered. */
export function fitVideoHeight(
  requestedHeight: number,
  offeredHeights: readonly number[],
): VideoHeightFit {
  const offered = offeredHeights.includes(requestedHeight);
  return {
    requestedHeight,
    status: offered ? 'offered' : 'not-offered',
    usableHeight: offered ? requestedHeight : undefined,
    largestOfferedHeight: Math.max(0, ...offeredHeights),
  };
}

/** Pixel width and height of a frame; `height` is the short side, so 720p 9:16 is 720 wide and 1280 tall. Always even numbers. */
export function videoFrameSize(shape: VideoShape, height: number): VideoFrameSize {
  // eslint-disable-next-line security/detect-object-injection -- shape is the closed VideoShape union
  const [wide, tall] = VIDEO_SHAPE_RATIO[shape];
  const long = Math.round((height * Math.max(wide, tall)) / Math.min(wide, tall) / 2) * 2;
  if (wide === tall) return { width: height, height };
  return wide > tall ? { width: long, height } : { width: height, height: long };
}
