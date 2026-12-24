import MarkdownIt from 'markdown-it';

import {
  ALLOWED_LINK_PROTOCOLS,
  CODE_LANGUAGE_PATTERN,
  DEFAULT_DOCUMENT_TITLE,
  HEBREW_LETTER,
  LTR_LETTER,
  MAX_HEADING_LEVEL,
  PERSIAN_LETTER,
  RTL_LETTER,
  SCRIPT_LANGUAGE_SHARE,
  SCRIPT_LANGUAGES,
  URDU_LETTER,
  URL_TEXT,
} from '../constants/document-render.constants';
import { BlockKind, InlineKind, TableAlign } from '../enums/document-node.enum';
import type {
  DocumentBlock,
  DocumentMeta,
  InlineMarks,
  InlineNode,
  LinkNode,
  MarkdownToken,
  TableBlock,
  TokenCursor,
} from '../types/markdown-document.types';
import { keepWrittenLines } from './markdown-lines.utility';
import { repairPipeTables } from './pipe-table.utility';

/**
 * An answer's Markdown as document blocks, parsed once for every format
 * (F3, ADR-107). Raw HTML is never interpreted: it arrives as text.
 */
export function parseMarkdownDocument(markdown: string): DocumentBlock[] {
  const parser = new MarkdownIt({ html: false, linkify: true });
  keepWrittenLines(parser);
  const cursor: TokenCursor = { tokens: parser.parse(repairPipeTables(markdown), {}), index: 0 };
  return parseBlocks(cursor, null);
}

/** The title (first heading, else the fallback), main direction and language of a document. */
export function documentMeta(blocks: DocumentBlock[], fallbackTitle: string | null): DocumentMeta {
  const heading = blocks.find((block) => block.kind === BlockKind.HEADING);
  const headingText = heading?.kind === BlockKind.HEADING ? inlineText(heading.content).trim() : '';
  const title = headingText.length > 0 ? headingText : (fallbackTitle ?? DEFAULT_DOCUMENT_TITLE);
  const text = blocks.map(blockText).join(' ');
  const rtl = documentIsRtl(blocks, isRightToLeft(text));
  return { title, rtl, language: rtl ? rtlScriptLanguage(text) : scriptLanguage(text) };
}

/**
 * Two of three decide: how the document opens, most of its paragraphs, and most of its letters. An
 * Arabic guide full of English commands is still Arabic, and an English one that quotes Arabic is
 * still English.
 */
function documentIsRtl(blocks: DocumentBlock[], letters: boolean): boolean {
  const votes = directionVotes(blocks);
  const paragraphs = majority(votes, letters);
  return [votes[0] ?? letters, paragraphs, letters].filter(Boolean).length > 1;
}

function directionVotes(blocks: DocumentBlock[]): boolean[] {
  return flattenBlocks(blocks).flatMap((block) => blockDirection(block) ?? []);
}

function majority(votes: boolean[], tie: boolean): boolean {
  const rtl = votes.filter(Boolean).length;
  return rtl * 2 === votes.length ? tie : rtl * 2 > votes.length;
}

/** Whether a block reads right to left; one without letters follows `fallback`. */
export function blockIsRtl(block: DocumentBlock, fallback: boolean): boolean {
  return blockDirection(block) ?? fallback;
}

/** Whether inline content reads right to left; content without letters follows `fallback`. */
export function inlineIsRtl(nodes: InlineNode[], fallback: boolean): boolean {
  return inlineDirection(nodes) ?? fallback;
}

/** A table follows its header: an Arabic price list of English products is an Arabic table. */
function blockDirection(block: DocumentBlock): boolean | null {
  switch (block.kind) {
    case BlockKind.HEADING:
    case BlockKind.PARAGRAPH:
      return inlineDirection(block.content);
    case BlockKind.TABLE:
      return inlineDirection(block.header.flat()) ?? inlineDirection(block.rows.flat(2));
    case BlockKind.LIST:
    case BlockKind.QUOTE: {
      const votes = directionVotes([block]);
      return votes.length === 0 ? null : majority(votes, isRightToLeft(blockText(block)));
    }
    case BlockKind.CODE:
    case BlockKind.RULE:
      return null;
  }
}

/** Code is Latin whatever the language around it, so it votes only when there is nothing else. */
function inlineDirection(nodes: InlineNode[]): boolean | null {
  return textDirection(proseText(nodes)) ?? textDirection(inlineText(nodes));
}

function textDirection(text: string): boolean | null {
  return /\p{L}/u.test(text) ? isRightToLeft(text) : null;
}

function proseText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === InlineKind.TEXT) {
        return node.marks.code ? ' ' : node.text;
      }
      return node.kind === InlineKind.LINK ? proseText(node.children) : ' ';
    })
    .join('');
}

/** The language a left-to-right text is certainly in ('ja', 'zh', 'hi', …), else null. */
function scriptLanguage(text: string): string | null {
  const letters = text.replaceAll(URL_TEXT, ' ').replaceAll(/[^\p{L}]/gu, '').length;
  const found = SCRIPT_LANGUAGES.find(
    ([, letter]) => (text.match(letter)?.length ?? 0) * SCRIPT_LANGUAGE_SHARE > letters,
  );
  return found?.[0] ?? null;
}

/**
 * Whether most letters belong to a right-to-left script, so a Persian or Arabic paragraph that
 * opens with "iPhone" still reads right to left. A tie goes to the first letter with a direction.
 */
export function isRightToLeft(text: string): boolean {
  let rtl = 0;
  let ltr = 0;
  let first: boolean | null = null;
  for (const char of text.replaceAll(URL_TEXT, ' ')) {
    if (!/\p{L}/u.test(char) && !RTL_LETTER.test(char)) {
      continue;
    }
    const isRtl = RTL_LETTER.test(char);
    if (isRtl && !/\p{L}/u.test(char)) {
      continue;
    }
    if (isRtl) {
      rtl += 1;
    } else if (LTR_LETTER.test(char)) {
      ltr += 1;
    }
    first ??= isRtl;
  }
  return rtl === ltr ? (first ?? false) : rtl > ltr;
}

/** The language of right-to-left text ('ar', 'fa', 'ur' or 'he'), or null for left-to-right. */
export function rtlLanguage(text: string): string | null {
  return isRightToLeft(text) ? rtlScriptLanguage(text) : null;
}

function rtlScriptLanguage(text: string): string {
  if (HEBREW_LETTER.test(text)) {
    return 'he';
  }
  if (URDU_LETTER.test(text)) {
    return 'ur';
  }
  return PERSIAN_LETTER.test(text) ? 'fa' : 'ar';
}

/** The visible text of inline nodes, marks dropped. */
export function inlineText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case InlineKind.TEXT:
          return node.text;
        case InlineKind.LINK:
          return inlineText(node.children);
        case InlineKind.BREAK:
          return '\n';
      }
    })
    .join('');
}

/** A block's visible text, used to decide direction. */
export function blockText(block: DocumentBlock): string {
  switch (block.kind) {
    case BlockKind.HEADING:
    case BlockKind.PARAGRAPH:
      return inlineText(block.content);
    case BlockKind.LIST:
      return block.items.map((item) => item.map(blockText).join(' ')).join(' ');
    case BlockKind.QUOTE:
      return block.blocks.map(blockText).join(' ');
    case BlockKind.TABLE:
      return [...block.header, ...block.rows.flat()].map(inlineText).join(' ');
    case BlockKind.CODE:
    case BlockKind.RULE:
      return '';
  }
}

/** Blocks with lists and quotes opened up, in reading order. */
export function flattenBlocks(blocks: DocumentBlock[]): DocumentBlock[] {
  return blocks.flatMap((block) => {
    if (block.kind === BlockKind.QUOTE) {
      return flattenBlocks(block.blocks);
    }
    return block.kind === BlockKind.LIST ? flattenBlocks(block.items.flat()) : [block];
  });
}

/** A link target a document may keep, or null to show the text only. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href);
    return ALLOWED_LINK_PROTOCOLS.includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function parseBlocks(cursor: TokenCursor, closeType: string | null): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  while (cursor.index < cursor.tokens.length) {
    const token = cursor.tokens[cursor.index];
    cursor.index += 1;
    if (token === undefined || token.type === closeType) {
      return blocks;
    }
    const block = parseBlock(cursor, token);
    if (block !== null) {
      blocks.push(block);
    }
  }
  return blocks;
}

function parseBlock(cursor: TokenCursor, token: MarkdownToken): DocumentBlock | null {
  switch (token.type) {
    case 'heading_open':
      return {
        kind: BlockKind.HEADING,
        level: Math.min(Number(token.tag.slice(1)) || 1, MAX_HEADING_LEVEL),
        content: takeInline(cursor),
      };
    case 'paragraph_open':
      return { kind: BlockKind.PARAGRAPH, content: takeInline(cursor) };
    case 'bullet_list_open':
    case 'ordered_list_open':
      return {
        kind: BlockKind.LIST,
        ordered: token.type === 'ordered_list_open',
        start: Number(attribute(token, 'start') ?? 1) || 1,
        items: parseListItems(cursor, token.type.replace('_open', '_close')),
      };
    case 'fence':
    case 'code_block':
      return {
        kind: BlockKind.CODE,
        language: codeLanguage(token.info),
        text: token.content.replace(/\n$/u, ''),
      };
    case 'blockquote_open':
      return { kind: BlockKind.QUOTE, blocks: parseBlocks(cursor, 'blockquote_close') };
    case 'table_open':
      return parseTable(cursor);
    case 'hr':
      return { kind: BlockKind.RULE };
    default:
      return null;
  }
}

/** The inline token after an opening token, and past its closing token. */
function takeInline(cursor: TokenCursor): InlineNode[] {
  const inline = cursor.tokens[cursor.index];
  cursor.index += 2;
  return parseInline(inline?.children ?? []);
}

function parseListItems(cursor: TokenCursor, closeType: string): DocumentBlock[][] {
  const items: DocumentBlock[][] = [];
  while (cursor.index < cursor.tokens.length) {
    const token = cursor.tokens[cursor.index];
    cursor.index += 1;
    if (token === undefined || token.type === closeType) {
      break;
    }
    if (token.type === 'list_item_open') {
      items.push(parseBlocks(cursor, 'list_item_close'));
    }
  }
  return items;
}

function parseTable(cursor: TokenCursor): TableBlock {
  const table: TableBlock = { kind: BlockKind.TABLE, aligns: [], header: [], rows: [] };
  let row: InlineNode[][] = [];
  let inHead = false;
  while (cursor.index < cursor.tokens.length) {
    const token = cursor.tokens[cursor.index];
    cursor.index += 1;
    if (token === undefined || token.type === 'table_close') {
      break;
    }
    if (token.type === 'thead_open') {
      inHead = true;
    } else if (token.type === 'thead_close') {
      inHead = false;
    } else if (token.type === 'tr_open') {
      row = [];
    } else if (token.type === 'tr_close') {
      if (inHead) {
        table.header = row;
      } else {
        table.rows.push(row);
      }
    } else if (token.type === 'th_open' || token.type === 'td_open') {
      if (inHead) {
        table.aligns.push(cellAlign(attribute(token, 'style')));
      }
      row.push(takeInline(cursor));
    }
  }
  return table;
}

function cellAlign(style: string | null): TableAlign {
  if (style?.includes('center') === true) {
    return TableAlign.CENTER;
  }
  if (style?.includes('right') === true) {
    return TableAlign.RIGHT;
  }
  return style?.includes('left') === true ? TableAlign.LEFT : TableAlign.NONE;
}

function codeLanguage(info: string): string | null {
  const language = info.trim().split(/\s/u)[0] ?? '';
  return CODE_LANGUAGE_PATTERN.test(language) ? language : null;
}

/**
 * Inline tokens as nodes. Emphasis nests by counting open markers; a link
 * collects its children until it closes.
 */
function parseInline(tokens: MarkdownToken[]): InlineNode[] {
  const root: InlineNode[] = [];
  const containers: InlineNode[][] = [root];
  const links: LinkNode[] = [];
  const depth = { bold: 0, italic: 0, strike: 0 };
  const target = (): InlineNode[] => containers.at(-1) ?? root;
  const marks = (code: boolean): InlineMarks => ({
    bold: depth.bold > 0,
    italic: depth.italic > 0,
    strike: depth.strike > 0,
    code,
  });

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        target().push({ kind: InlineKind.TEXT, text: token.content, marks: marks(false) });
        break;
      case 'code_inline':
        target().push({ kind: InlineKind.TEXT, text: token.content, marks: marks(true) });
        break;
      case 'softbreak':
        target().push({ kind: InlineKind.TEXT, text: ' ', marks: marks(false) });
        break;
      case 'hardbreak':
        target().push({ kind: InlineKind.BREAK });
        break;
      case 'strong_open':
      case 'strong_close':
        depth.bold += token.nesting;
        break;
      case 'em_open':
      case 'em_close':
        depth.italic += token.nesting;
        break;
      case 's_open':
      case 's_close':
        depth.strike += token.nesting;
        break;
      case 'image':
        target().push({ kind: InlineKind.TEXT, text: token.content, marks: marks(false) });
        break;
      case 'link_open': {
        const link: LinkNode = {
          kind: InlineKind.LINK,
          href: attribute(token, 'href') ?? '',
          children: [],
        };
        links.push(link);
        containers.push(link.children);
        break;
      }
      case 'link_close': {
        containers.pop();
        const link = links.pop();
        if (link !== undefined) {
          const href = safeHref(link.href);
          if (href === null) {
            // A loop: a link can hold more children than a call can take as arguments.
            for (const child of link.children) {
              target().push(child);
            }
          } else {
            target().push({ ...link, href });
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return root;
}

/** A token attribute as text (markdown-it types allow numbers). */
function attribute(token: MarkdownToken, name: string): string | null {
  const value = token.attrGet(name);
  return value === null ? null : String(value);
}
