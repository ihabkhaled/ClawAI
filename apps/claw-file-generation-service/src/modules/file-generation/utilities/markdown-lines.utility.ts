import type MarkdownIt from 'markdown-it';

import {
  HTML_LINE_BREAK,
  LINE_BLOCK_MAX_CHARS,
  UNSPACED_SCRIPT_CHAR,
} from '../constants/document-render.constants';
import type { MarkdownToken } from '../types/markdown-document.types';

/**
 * Line breaks as the writer meant them, for every format that renders Markdown.
 * - `<br>`, the only way to break a line in a Markdown table cell, is a break and not text.
 * - Short lines under each other (an address, a signature, a poem) stay lines; Markdown would run
 *   them together. Long wrapped lines are still one paragraph.
 * - A wrapped Chinese, Japanese or Thai line is joined without a space, as those scripts use none.
 */
export function keepWrittenLines(parser: InstanceType<typeof MarkdownIt>): void {
  parser.core.ruler.push('claw_lines', (state) => {
    for (const token of state.tokens) {
      if (token.type === 'inline' && token.children !== null) {
        const isLineBlock = hasOnlyShortLines(token.content);
        token.children = token.children.flatMap((child, index, siblings) => {
          if (child.type === 'text') {
            return splitAtBreaks(child, () => new state.Token('hardbreak', 'br', 0));
          }
          if (child.type !== 'softbreak') {
            return [child];
          }
          if (isLineBlock) {
            return [new state.Token('hardbreak', 'br', 0)];
          }
          return joinsWithoutSpace(siblings.at(index - 1), siblings.at(index + 1)) ? [] : [child];
        });
      }
    }
  });
}

function hasOnlyShortLines(content: string): boolean {
  return content
    .split('\n')
    .slice(0, -1)
    .every((line) => line.trim().length <= LINE_BLOCK_MAX_CHARS);
}

function splitAtBreaks(token: MarkdownToken, lineBreak: () => MarkdownToken): MarkdownToken[] {
  const parts = token.content.split(HTML_LINE_BREAK);
  return parts.length === 1
    ? [token]
    : parts.flatMap((part, index) => {
        const text = Object.assign(Object.create(Object.getPrototypeOf(token)), token, {
          content: part,
        }) as MarkdownToken;
        return index === 0 ? [text] : [lineBreak(), text];
      });
}

function joinsWithoutSpace(
  before: MarkdownToken | undefined,
  after: MarkdownToken | undefined,
): boolean {
  return (
    UNSPACED_SCRIPT_CHAR.test(before?.content.at(-1) ?? '') &&
    UNSPACED_SCRIPT_CHAR.test(after?.content.at(0) ?? '')
  );
}
