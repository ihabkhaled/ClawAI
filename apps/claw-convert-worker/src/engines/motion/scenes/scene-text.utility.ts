import {
  BIDI_CONTROLS,
  DIGIT,
  FULL_WIDTH_FORMS,
  graphemeSegmenter,
  LONE_SURROGATES,
  MARK,
  NON_CHARACTERS,
  SPACE,
  STRONG_LTR,
  STRONG_RTL,
  UPPER,
  wordSegmenters,
  XML_ESCAPES,
} from './scene-internal.constants';
import {
  BOLD_WEIGHT,
  BOLD_WIDENING,
  BREAKING_SCRIPTS,
  CJK_SANS,
  CJK_SERIF,
  CJK_VARIANTS,
  COMPLEX_SCRIPTS,
  ELLIPSIS,
  EMOJI_WIDTH,
  FONT_ARABIC_SANS,
  FONT_ARABIC_SERIF,
  FONT_HEBREW,
  FONT_INDIC,
  FONT_MONO,
  FONT_SANS,
  FONT_SERIF,
  FONT_THAI,
  FULL_WIDTH,
  HYPHENS,
  LATIN_WIDTHS,
  LETTER_SCRIPTS,
  MAX_DRAWN_TEXT_CHARS,
  MONO_WIDTH,
  NARROW_LETTERS,
  NO_LINE_END,
  NO_LINE_START,
  RTL_LANGUAGES,
  SCRIPT_TESTS,
  SCRIPT_WIDTHS,
  TEXT_SAFETY,
  TRADITIONAL_HAN_TAGS,
  WIDE_LETTERS,
} from './scene.constants';
import { ScriptKind } from './scene.enums';

function wordSegmenter(language: string): Intl.Segmenter {
  const known = wordSegmenters.get(language);
  if (known) {
    return known;
  }
  let made: Intl.Segmenter;
  try {
    made = new Intl.Segmenter(language, { granularity: 'word' });
  } catch {
    made = new Intl.Segmenter('en', { granularity: 'word' });
  }
  wordSegmenters.set(language, made);
  return made;
}

export function graphemesOf(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

/** Text a model wrote, made safe to draw: no controls, no bidi overrides, tidy spaces, a hard length cap. */
export function cleanText(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  return text
    .slice(0, MAX_DRAWN_TEXT_CHARS)
    .normalize('NFC')
    .replaceAll(LONE_SURROGATES, '')
    .replaceAll(/(?![\n\t])\p{Cc}/gu, ' ')
    .replaceAll(BIDI_CONTROLS, '')
    .replaceAll(NON_CHARACTERS, '')
    .replaceAll(/\r\n?/gu, '\n')
    .replaceAll(/[^\S\n]+/gu, ' ')
    .replaceAll(/ ?\n ?/gu, '\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
}

export function escapeXml(text: string): string {
  return text.replaceAll(/[&<>"'(@]/gu, (char) => XML_ESCAPES.get(char) ?? char);
}

export function scriptOf(char: string): ScriptKind {
  for (const [kind, test] of SCRIPT_TESTS) {
    if (test.test(char)) {
      return kind;
    }
  }
  return /\p{L}/u.test(char) ? ScriptKind.OTHER : ScriptKind.COMMON;
}

export function scriptsIn(text: string): Set<ScriptKind> {
  const found = new Set<ScriptKind>();
  for (const grapheme of graphemesOf(text)) {
    const kind = scriptOf(grapheme);
    if (kind !== ScriptKind.COMMON) {
      found.add(kind);
    }
  }
  return found;
}

/** A line shaped as one run only when it has no complex script beside another letter script. */
export function mixesScripts(text: string): boolean {
  const letters = [...scriptsIn(text)].filter((kind) => LETTER_SCRIPTS.has(kind));
  return letters.length > 1 && letters.some((kind) => COMPLEX_SCRIPTS.has(kind));
}

export function languageBase(language: string): string {
  return language.toLowerCase().split(/[-_]/u)[0] ?? 'en';
}

/** The first strong letter decides; a text with none follows its language. */
export function isRtlText(text: string, language: string): boolean {
  for (const grapheme of graphemesOf(text)) {
    if (STRONG_RTL.test(grapheme)) {
      return true;
    }
    if (STRONG_LTR.test(grapheme)) {
      return false;
    }
  }
  return RTL_LANGUAGES.has(languageBase(language));
}

function latinWidth(char: string): number {
  if (SPACE.test(char)) {
    return LATIN_WIDTHS.space;
  }
  if (NARROW_LETTERS.includes(char)) {
    return LATIN_WIDTHS.narrow;
  }
  if (WIDE_LETTERS.includes(char)) {
    return LATIN_WIDTHS.wide;
  }
  if (DIGIT.test(char)) {
    return LATIN_WIDTHS.digit;
  }
  return UPPER.test(char) ? LATIN_WIDTHS.upper : LATIN_WIDTHS.other;
}

function graphemeWidth(grapheme: string): number {
  if (MARK.test(grapheme)) {
    return 0;
  }
  if (FULL_WIDTH_FORMS.test(grapheme)) {
    return FULL_WIDTH;
  }
  const kind = scriptOf(grapheme);
  switch (kind) {
    case ScriptKind.HAN:
    case ScriptKind.KANA:
    case ScriptKind.HANGUL:
      return FULL_WIDTH;
    case ScriptKind.EMOJI:
      return EMOJI_WIDTH;
    case ScriptKind.LATIN:
    case ScriptKind.COMMON:
      return latinWidth(grapheme);
    default:
      return SCRIPT_WIDTHS.get(kind) ?? FULL_WIDTH;
  }
}

/** An estimate in pixels, a little wide on purpose: no font is read, so a line must never run out of its box. */
export function measureText(text: string, size: number, weight: number, mono = false): number {
  const widening = weight >= BOLD_WEIGHT && !mono ? BOLD_WIDENING : 1;
  let total = 0;
  for (const grapheme of graphemesOf(text)) {
    const width = graphemeWidth(grapheme);
    total += mono && width < FULL_WIDTH ? MONO_WIDTH : width;
  }
  return total * size * widening * TEXT_SAFETY;
}

function lastChar(text: string): string {
  return graphemesOf(text).at(-1) ?? '';
}

function firstChar(text: string): string {
  return graphemesOf(text)[0] ?? '';
}

function canBreak(before: string, after: string): boolean {
  const previous = lastChar(before);
  const next = firstChar(after);
  if (SPACE.test(next) || NO_LINE_START.has(next) || NO_LINE_END.has(previous)) {
    return false;
  }
  if (SPACE.test(previous) || HYPHENS.has(previous)) {
    return true;
  }
  return BREAKING_SCRIPTS.has(scriptOf(previous)) || BREAKING_SCRIPTS.has(scriptOf(next));
}

/** Pieces a line may be cut between: words, or Chinese, Japanese and Thai dictionary words, with closing marks kept on their word. */
export function breakUnits(text: string, language: string): string[] {
  const units: string[] = [];
  for (const part of wordSegmenter(language).segment(text)) {
    const last = units.at(-1);
    if (last !== undefined && !canBreak(last, part.segment)) {
      units[units.length - 1] = last + part.segment;
    } else {
      units.push(part.segment);
    }
  }
  return units;
}

/** A word wider than a whole line: cut between letters, never inside one. */
function splitLong(
  unit: string,
  width: number,
  size: number,
  weight: number,
  mono: boolean,
): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const grapheme of graphemesOf(unit)) {
    if (current !== '' && measureText(current + grapheme, size, weight, mono) > width) {
      chunks.push(current);
      current = grapheme;
    } else {
      current += grapheme;
    }
  }
  if (current !== '') {
    chunks.push(current);
  }
  return chunks;
}

function wrapParagraph(
  paragraph: string,
  width: number,
  size: number,
  weight: number,
  language: string,
  mono: boolean,
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const unit of breakUnits(paragraph, language)) {
    const candidate = current + unit;
    if (measureText(candidate.trimEnd(), size, weight, mono) <= width) {
      current = candidate;
      continue;
    }
    if (current.trim() !== '') {
      lines.push(current.trimEnd());
    }
    const start = unit.trimStart();
    if (measureText(start.trimEnd(), size, weight, mono) <= width) {
      current = start;
      continue;
    }
    const chunks = splitLong(start.trimEnd(), width, size, weight, mono);
    current = chunks.pop() ?? '';
    lines.push(...chunks);
  }
  if (current.trim() !== '') {
    lines.push(current.trimEnd());
  }
  return lines;
}

/** Lines of at most `width` pixels. A blank line between paragraphs is kept as an empty string. */
export function wrapText(
  text: string,
  width: number,
  size: number,
  weight: number,
  language: string,
  mono = false,
): string[] {
  return text
    .split('\n')
    .flatMap((paragraph) =>
      paragraph.trim() === ''
        ? ['']
        : wrapParagraph(paragraph, width, size, weight, language, mono),
    );
}

export function ellipsize(
  line: string,
  width: number,
  size: number,
  weight: number,
  mono = false,
): string {
  const kept = graphemesOf(line);
  while (kept.length > 0 && measureText(kept.join('') + ELLIPSIS, size, weight, mono) > width) {
    kept.pop();
  }
  return kept.join('').trimEnd() + ELLIPSIS;
}

function cjkVariant(language: string, scripts: ReadonlySet<ScriptKind>): string {
  const base = languageBase(language);
  if (base === 'ja' || (scripts.has(ScriptKind.KANA) && base !== 'zh')) {
    return CJK_VARIANTS.kana;
  }
  if (base === 'ko' || (scripts.has(ScriptKind.HANGUL) && base !== 'zh')) {
    return CJK_VARIANTS.hangul;
  }
  const tags = language.toLowerCase().split(/[-_]/u).slice(1);
  return tags.some((tag) => TRADITIONAL_HAN_TAGS.includes(tag))
    ? CJK_VARIANTS.traditional
    : CJK_VARIANTS.han;
}

/** The font list for a block: the script's own fonts first, the style's Latin font last. */
export function fontFamily(
  scripts: ReadonlySet<ScriptKind>,
  language: string,
  serif: boolean,
  mono = false,
): string {
  const families: string[] = [];
  const add = (kind: ScriptKind, family: string): void => {
    if (scripts.has(kind)) {
      families.push(family);
    }
  };
  add(ScriptKind.ARABIC, serif ? FONT_ARABIC_SERIF : FONT_ARABIC_SANS);
  add(ScriptKind.HEBREW, FONT_HEBREW);
  add(ScriptKind.INDIC, FONT_INDIC);
  add(ScriptKind.THAI, FONT_THAI);
  if ([ScriptKind.HAN, ScriptKind.KANA, ScriptKind.HANGUL].some((kind) => scripts.has(kind))) {
    families.push(`${serif ? CJK_SERIF : CJK_SANS} ${cjkVariant(language, scripts)}`);
  }
  families.push(...(mono ? [FONT_MONO] : []), serif ? FONT_SERIF : FONT_SANS, FONT_SANS);
  return families.map((family) => `'${family}'`).join(', ');
}
