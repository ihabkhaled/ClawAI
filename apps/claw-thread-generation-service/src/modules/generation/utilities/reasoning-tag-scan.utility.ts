import {
  LONG_S,
  REASONING_CLOSE_TAG_PATTERN,
  REASONING_OPEN_START_PATTERN,
  REASONING_TAG_END,
} from '../constants/output-retry.constants';
import type { TextRange } from '../types/citation-marker.types';

/** A tag name as the `iu` flags compare it: case folded (`K` lower-cases to `k`, the long s is `s`). */
function foldedName(name: string): string {
  return name.toLowerCase().replaceAll(LONG_S, 's');
}

/** Every closing tag of the text, in order, listed under its folded name. */
function closingTagsByName(text: string): Map<string, TextRange[]> {
  const byName = new Map<string, TextRange[]>();
  for (const tag of text.matchAll(REASONING_CLOSE_TAG_PATTERN)) {
    const key = foldedName(tag[1] ?? '');
    const list = byName.get(key) ?? [];
    list.push({ start: tag.index, end: tag.index + tag[0].length });
    byName.set(key, list);
  }
  return byName;
}

/**
 * The text without its closed reasoning blocks (`<think ...>` up to the first `</think>` of the
 * same name, any case): the same result as `replaceAll` of the regex
 * `<(think|thinking|thought|reasoning|reflection)\b[^>]*>[\s\S]*?<\/\1\s*>` (`giu`). That regex
 * re-read the rest of the reply from every opening tag that had no `>` or no closing tag after it,
 * so one hostile reply cost the square of its length. Here the closing tags are listed once, the
 * first `>` after an opening tag is looked up once for all tags before it, and a closing tag is
 * taken from a list that only moves forward.
 */
export function removeReasoningBlocks(text: string): string {
  const closings = closingTagsByName(text);
  const cursors = new Map<string, number>();
  let output = '';
  let copied = 0;
  let tagEnd = -1;
  for (const opening of text.matchAll(REASONING_OPEN_START_PATTERN)) {
    if (opening.index < copied) continue;
    const nameEnd = opening.index + opening[0].length;
    if (tagEnd < nameEnd) tagEnd = text.indexOf(REASONING_TAG_END, nameEnd);
    // No `>` after this tag means none after any later one: no opening tag is left.
    if (tagEnd < 0) break;
    const key = foldedName(opening[1] ?? '');
    const list = closings.get(key) ?? [];
    let cursor = cursors.get(key) ?? 0;
    while (cursor < list.length && (list.at(cursor)?.start ?? 0) <= tagEnd) cursor += 1;
    cursors.set(key, cursor);
    const closing = list.at(cursor);
    if (closing === undefined) continue;
    output += text.slice(copied, opening.index);
    copied = closing.end;
  }
  return output + text.slice(copied);
}

/**
 * Where the first opening reasoning tag (`<think ...>`, with its `>`) starts, or -1: the same
 * place as `exec` of the regex `<(think|thinking|thought|reasoning|reflection)\b[^>]*>` (`iu`).
 * A first tag with no `>` after it means no tag has one, so the answer is read from one tag only.
 */
export function firstOpeningTagAt(text: string): number {
  const first = text.matchAll(REASONING_OPEN_START_PATTERN).next();
  if (first.done) return -1;
  const { index } = first.value;
  return text.includes(REASONING_TAG_END, index + first.value[0].length) ? index : -1;
}

/** Index and end of the last closing reasoning tag, or null when there is none. */
export function lastClosingTag(text: string): TextRange | null {
  let last: TextRange | null = null;
  for (const tag of text.matchAll(REASONING_CLOSE_TAG_PATTERN)) {
    last = { start: tag.index, end: tag.index + tag[0].length };
  }
  return last;
}
