import MarkdownIt from 'markdown-it';

import { escapeHtml } from './html-escape.utility';
import type { MarkdownToken } from '../types/markdown-document.types';
import type { OpenHtmlBlock } from '../types/directed-html.types';
import { isRightToLeft } from './markdown-document.utility';
import { keepWrittenLines } from './markdown-lines.utility';

/** Rows and row groups follow their table. */
const UNDIRECTED_TOKENS: ReadonlySet<string> = new Set(['thead_open', 'tbody_open', 'tr_open']);

/**
 * Markdown as HTML with a direction on every block, so an English paragraph in an Arabic page (or
 * the reverse) reads the right way. Raw HTML stays escaped (`html: false`).
 */
export function renderDirectedHtml(content: string): string {
  const parser = new MarkdownIt({ html: false, linkify: true });
  keepWrittenLines(parser);
  parser.core.ruler.push('claw_direction', (state) => {
    const open: OpenHtmlBlock[] = [];
    for (const token of state.tokens) {
      if (token.nesting === 1) {
        open.push({ token, header: '', text: '' });
      } else if (token.type === 'inline') {
        addText(open, token);
      } else if (token.nesting === -1) {
        const block = open.pop();
        const direction = block === undefined ? null : directionOf(block);
        if (direction !== null) {
          block?.token.attrSet('dir', direction);
        }
      }
    }
  });
  // A picture is its text: a remote one would tell its address what the reader opened and when.
  parser.renderer.rules['image'] = (tokens, index) => escapeHtml(tokens.at(index)?.content ?? '');
  // A table wider than the page scrolls in its own box instead of being cut.
  parser.renderer.rules['table_open'] = (tokens, index, options, _env, self) =>
    `<div class="table">${self.renderToken(tokens, index, options)}`;
  parser.renderer.rules['table_close'] = () => '</table>\n</div>\n';
  return parser.render(content);
}

/** Code is Latin whatever the language around it, so it does not decide unless it is alone. */
function addText(open: OpenHtmlBlock[], token: MarkdownToken): void {
  const prose = (token.children ?? [])
    .map((child) => (child.type === 'text' ? child.content : ' '))
    .join('');
  const text = /\p{L}/u.test(prose) ? prose : token.content;
  const isHeaderCell = open.at(-1)?.token.type === 'th_open';
  for (const block of open) {
    block.text += ` ${text}`;
    block.header += isHeaderCell ? ` ${text}` : '';
  }
}

function directionOf({ token, header, text }: OpenHtmlBlock): 'ltr' | 'rtl' | null {
  if (token.hidden || UNDIRECTED_TOKENS.has(token.type)) {
    return null;
  }
  const decisive = token.type === 'table_open' && /\p{L}/u.test(header) ? header : text;
  if (/\p{L}/u.test(decisive)) {
    return isRightToLeft(decisive) ? 'rtl' : 'ltr';
  }
  // "-5" would show as "5-" in a right-to-left table.
  return token.type === 'td_open' && /\d/u.test(text) ? 'ltr' : null;
}
