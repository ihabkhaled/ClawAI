import {
  ASCII_PUNCTUATION,
  BACKTICK_RUN,
  LINE_BREAK,
  MIN_FENCE_BACKTICKS,
  NON_BREAKING_SPACE_ENTITY,
  TAB_WIDTH,
} from './markdown-source.constants';
import type { BoundedMarkdown } from './markdown-source.types';

/**
 * Text that is not Markdown, written as Markdown that renders as the same text (ADR-315): a user's
 * file handed to a Markdown renderer must keep its lines and cells, and its `*` or `#` must stay a
 * character, not become formatting.
 */
export function escapeMarkdown(text: string): string {
  return text.replaceAll(ASCII_PUNCTUATION, '\\$&');
}

/** Plain lines: each one breaks, blank lines separate paragraphs, indentation is kept. */
export function plainTextToMarkdown(text: string): string {
  return plainTextToBoundedMarkdown(text, Number.MAX_SAFE_INTEGER).markdown;
}

/** The same, never longer than `maxChars`: no more of the source is read than could fit. */
export function plainTextToBoundedMarkdown(text: string, maxChars: number): BoundedMarkdown {
  let markdown = '';
  let blank = false;
  for (const raw of text.slice(0, maxChars).split(LINE_BREAK)) {
    const line = markdownLine(raw);
    if (line === '') {
      blank = true;
      continue;
    }
    const gap = blank ? '\n\n' : '\\\n';
    const joined = markdown === '' ? line : `${gap}${line}`;
    if (markdown.length + joined.length > maxChars) {
      // A first line too long by itself still gives its start; escaping at most doubles it.
      const start = markdownLine(raw.slice(0, Math.floor(maxChars / 2)));
      return { markdown: markdown === '' ? start : markdown, cut: true };
    }
    markdown += joined;
    blank = false;
  }
  return { markdown, cut: text.length > maxChars };
}

/** Rows as one pipe table, the first row its header. */
export function tableToMarkdown(rows: readonly (readonly string[])[]): string {
  return tableToBoundedMarkdown(rows, Number.MAX_SAFE_INTEGER).markdown;
}

/**
 * The same, stopping at the last whole row that fits. Every row is padded to the widest, so the
 * caller limits columns and cells before this is called.
 */
export function tableToBoundedMarkdown(
  rows: readonly (readonly string[])[],
  maxChars: number,
): BoundedMarkdown {
  const columns = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (columns === 0) {
    return { markdown: '', cut: false };
  }
  const line = (row: readonly string[]): string =>
    `| ${Array.from({ length: columns }, (_, index) => cellText(row.at(index) ?? '')).join(' | ')} |`;
  let markdown = `${line(rows.at(0) ?? [])}\n|${' --- |'.repeat(columns)}`;
  if (markdown.length > maxChars) {
    return { markdown: '', cut: true };
  }
  for (let index = 1; index < rows.length; index += 1) {
    const next = `\n${line(rows.at(index) ?? [])}`;
    if (markdown.length + next.length > maxChars) {
      return { markdown, cut: true };
    }
    markdown += next;
  }
  return { markdown, cut: false };
}

/** Text shown exactly as written, for code and data. */
export function fencedMarkdown(text: string): string {
  const longest = [...text.matchAll(BACKTICK_RUN)].reduce(
    (most, match) => Math.max(most, match[0].length),
    0,
  );
  const fence = '`'.repeat(Math.max(MIN_FENCE_BACKTICKS, longest + 1));
  return `${fence}\n${text}\n${fence}`;
}

function markdownLine(line: string): string {
  const content = line.trimStart();
  if (content === '') {
    return '';
  }
  const indent = line
    .slice(0, line.length - content.length)
    .replaceAll('\t', ' '.repeat(TAB_WIDTH));
  return `${NON_BREAKING_SPACE_ENTITY.repeat(indent.length)}${escapeMarkdown(content.trimEnd())}`;
}

function cellText(value: string): string {
  return escapeMarkdown(value.replaceAll(LINE_BREAK, ' ').replaceAll('\t', ' '));
}
