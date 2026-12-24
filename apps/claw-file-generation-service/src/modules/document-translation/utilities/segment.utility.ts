import {
  HAS_LETTER,
  LENGTH_SLACK_CHARS,
  MARK_CLOSE,
  MARK_OPEN,
  MARKED_PART,
  PROTECTED_TOKENS,
  PROTECTED_TRAILING,
} from '../constants/document-translation.constants';
import type { TranslationUnit, WorkItem } from '../types/document-translation.types';

export function needsTranslation(text: string): boolean {
  return HAS_LETTER.test(text);
}

export function unitNeedsTranslation(unit: TranslationUnit): boolean {
  return unit.parts.some(needsTranslation);
}

/** The unit as one string; several formatted pieces are numbered so they can be put back. */
export function wireText(unit: TranslationUnit): string {
  const [only] = unit.parts;
  if (unit.parts.length === 1) {
    return (only ?? '').trim();
  }
  return unit.parts
    .map((part, index) => {
      const mark = String(index + 1);
      return `${MARK_OPEN}${mark}${MARK_CLOSE}${part}${MARK_OPEN}/${mark}${MARK_CLOSE}`;
    })
    .join('');
}

/** A part carrying a marker character itself cannot be marked; it is sent piece by piece. */
export function canMark(unit: TranslationUnit): boolean {
  return (
    unit.parts.length === 1 ||
    unit.parts.every((part) => !part.includes(MARK_OPEN) && !part.includes(MARK_CLOSE))
  );
}

/** The pieces of a marked answer, or null unless every mark is there once, in order. */
export function splitMarked(answer: string, count: number): string[] | null {
  const parts: string[] = [];
  const rest = answer.replaceAll(
    MARKED_PART,
    (_whole, open: string, body: string, close: string) => {
      if (Number(open) === parts.length + 1 && open === close) {
        parts.push(body);
        return '';
      }
      return MARK_OPEN;
    },
  );
  return parts.length === count && rest.trim() === '' ? parts : null;
}

/** Puts the source's outer whitespace back around the translation. */
export function keepEdges(source: string, translated: string): string {
  const lead = source.slice(0, source.length - source.trimStart().length);
  const tail = source.slice(source.trimEnd().length);
  return `${lead}${translated.trim()}${tail}`;
}

function protectedTokens(text: string): string[] {
  return (text.match(PROTECTED_TOKENS) ?? []).map((token) => {
    let end = token.length;
    while (end > 0 && PROTECTED_TRAILING.includes(token.charAt(end - 1))) {
      end -= 1;
    }
    return token.slice(0, end);
  });
}

/** Not empty, not wildly longer, links and placeholders intact, marks complete. */
export function acceptable(
  item: WorkItem,
  answer: string,
  markedParts: number,
  maxLengthPercent: number,
): boolean {
  const text = answer.trim();
  const longest = (item.text.length * maxLengthPercent) / 100 + LENGTH_SLACK_CHARS;
  if (text === '' || text.length > longest) {
    return false;
  }
  if (protectedTokens(item.text).some((token) => !text.includes(token))) {
    return false;
  }
  if (markedParts > 1) {
    return splitMarked(text, markedParts) !== null;
  }
  return !text.includes(MARK_OPEN) || item.text.includes(MARK_OPEN);
}

export function toBatches(items: readonly WorkItem[], count: number, chars: number): WorkItem[][] {
  const batches: WorkItem[][] = [];
  let current: WorkItem[] = [];
  let size = 0;
  for (const item of items) {
    if (current.length >= count || (current.length > 0 && size + item.text.length > chars)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.text.length;
  }
  return current.length > 0 ? [...batches, current] : batches;
}
