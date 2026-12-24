import {
  DOCUMENT_BODY_FONTS,
  DOCUMENT_MONO_FONTS,
  LANDSCAPE_TABLE_COLUMNS,
  LANGUAGE_BODY_FONTS,
  MATH_FONTS,
  MATH_OPERATOR,
  PDF_BODY_POINTS,
  PDF_LETTER_RATIO,
  PDF_LINE_TOP,
  PDF_MIN_TABLE_POINTS,
  PDF_TEXT_WIDTH,
  WORD_BREAK,
} from '../constants/document-render.constants';
import { BlockKind, InlineKind, TableAlign } from '../enums/document-node.enum';
import type {
  DocumentBlock,
  DocumentMeta,
  InlineNode,
  TableBlock,
  TextNode,
} from '../types/markdown-document.types';
import type { TypstContext } from '../types/typst.types';
import { columnsOf, hasWideTable } from './document-table.utility';
import { blockIsRtl, inlineIsRtl, inlineText } from './markdown-document.utility';
import { displayWidth, splitByWidth } from './text-width.utility';

/**
 * A Typst document for the blocks (F3, ADR-107).
 *
 * Every piece of the answer's text is emitted as a Typst string literal
 * (`#"…"`) and never as markup. The model's output can therefore not become
 * Typst code: `#read`, `#include`, `#import` or a `#set` written in an answer
 * is printed, not run. That is the whole injection defence, so keep it: no
 * text reaches the source any other way.
 */
export function renderTypstDocument(blocks: DocumentBlock[], meta: DocumentMeta): string {
  const isLandscape = hasWideTable(blocks);
  const direction = meta.rtl ? ', dir: rtl' : '';
  const lang = meta.language === null ? '' : `, lang: ${typstString(meta.language)}`;
  // Nastaliq is far taller than any other script, and keeps the height of its own font.
  const top = meta.language === 'ur' ? '' : `, top-edge: ${PDF_LINE_TOP}`;
  const bar = `(${meta.rtl ? 'right' : 'left'}: 2pt + luma(190))`;
  const preamble = [
    `#set document(title: ${typstString(meta.title)})`,
    `#set page(paper: "a4", flipped: ${String(isLandscape)}, margin: 2cm, numbering: "1")`,
    `#set text(font: ${typstArray(bodyFonts(meta.language))}, size: ${String(PDF_BODY_POINTS)}pt${top}${direction}${lang})`,
    '#set par(justify: false, leading: 0.7em, spacing: 1.1em)',
    '#show heading: set block(above: 1.5em, below: 0.9em)',
    `#show quote.where(block: true): block.with(stroke: ${bar}, inset: (x: 4pt, y: 2pt))`,
    `#show raw: set text(font: ${typstArray(DOCUMENT_MONO_FONTS)}, size: 9.5pt)`,
    '#show raw.where(block: true): block.with(fill: luma(245), inset: 8pt, radius: 3pt, width: 100%)',
    '#show raw: set text(dir: ltr)',
    '#show link: underline',
    '#set table(stroke: 0.5pt + luma(180), inset: 6pt)',
  ];
  const pageWidth = isLandscape ? PDF_TEXT_WIDTH.landscape : PDF_TEXT_WIDTH.portrait;
  const context: TypstContext = {
    rtl: meta.rtl,
    pageWidth,
    letters: lettersIn(pageWidth, PDF_BODY_POINTS),
  };
  const body = renderBlocks(blocks, context);
  if (MATH_OPERATOR.test(body)) {
    preamble.push(
      `#show regex(${typstString(MATH_OPERATOR.source)}): set text(font: ${typstArray(MATH_FONTS)})`,
    );
  }
  return `${preamble.join('\n')}\n\n${body}`;
}

/** Latin first, then the fonts of the language: Japanese and Chinese draw one character two ways. */
function bodyFonts(language: string | null): readonly string[] {
  const own = LANGUAGE_BODY_FONTS.get(language ?? '');
  const [latin, ...others] = DOCUMENT_BODY_FONTS;
  return own === undefined || latin === undefined
    ? DOCUMENT_BODY_FONTS
    : [latin, own, ...others.filter((font) => font !== own)];
}

function lettersIn(points: number, size: number): number {
  return Math.max(1, Math.floor(points / (size * PDF_LETTER_RATIO)));
}

/** A Typst string literal holding exactly `value`. */
export function typstString(value: string): string {
  let escaped = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\\') {
      escaped += '\\\\';
    } else if (char === '"') {
      escaped += '\\"';
    } else if (char === '\n') {
      escaped += '\\n';
    } else if (char === '\t') {
      escaped += '\\t';
    } else if (code < 0x20 || code === 0x7f) {
      // Other control characters have no business in a document.
      continue;
    } else {
      escaped += char;
    }
  }
  return `"${escaped}"`;
}

function typstArray(values: readonly string[]): string {
  return `(${values.map(typstString).join(', ')},)`;
}

function renderBlocks(blocks: DocumentBlock[], context: TypstContext): string {
  return blocks.map((block) => renderBlock(block, context)).join('\n\n');
}

function renderBlock(block: DocumentBlock, context: TypstContext): string {
  switch (block.kind) {
    case BlockKind.HEADING:
      return directed(
        block,
        context,
        ({ letters }) =>
          `#heading(level: ${String(block.level)})[${renderInline(block.content, letters)}]`,
      );
    case BlockKind.PARAGRAPH:
      return directed(
        block,
        context,
        ({ letters }) => `#par[${renderInline(block.content, letters)}]`,
      );
    case BlockKind.LIST:
      return directed(block, context, (inside) => {
        const items = block.items.map((item) => `[${renderBlocks(item, inside)}]`).join(', ');
        return block.ordered ? `#enum(start: ${String(block.start)}, ${items})` : `#list(${items})`;
      });
    case BlockKind.CODE:
      return `#raw(${typstString(block.text)}, block: true${
        block.language === null ? '' : `, lang: ${typstString(block.language)}`
      })`;
    case BlockKind.QUOTE:
      return `#quote(block: true)[${renderBlocks(block.blocks, context)}]`;
    case BlockKind.TABLE:
      return directed(block, context, (inside) => renderTable(block, inside));
    case BlockKind.RULE:
      return '#line(length: 100%, stroke: 0.5pt + luma(180))';
  }
}

/** A block whose direction differs from what is around it gets its own. */
function directed(
  block: DocumentBlock,
  context: TypstContext,
  markup: (inside: TypstContext) => string,
): string {
  const rtl = blockIsRtl(block, context.rtl);
  const inside = markup({ ...context, rtl });
  return rtl === context.rtl ? inside : withDirection(inside, rtl);
}

function withDirection(markup: string, rtl: boolean): string {
  return `#[#set text(dir: ${rtl ? 'rtl' : 'ltr'})\n${markup}]`;
}

/**
 * Columns share the page and never run off it: a table with many columns is set smaller, and only
 * a word wider than its column may break.
 */
function renderTable(table: TableBlock, { rtl, pageWidth }: TypstContext): string {
  const columns = columnsOf(table);
  const size = tablePoints(columns);
  const inset = columns < LANDSCAPE_TABLE_COLUMNS ? 6 : 3;
  const letters = lettersIn(pageWidth / columns - 2 * inset, size);
  const cells = (row: InlineNode[][], header: boolean): string[] =>
    Array.from({ length: columns }, (_, index) => {
      const nodes = row.at(index) ?? [];
      const content = cellContent(nodes, rtl, letters);
      return header ? `[#strong[${content}]]` : `[${content}]`;
    });
  const aligns = Array.from({ length: columns }, (_, index) =>
    typstAlign(table.aligns.at(index), rtl),
  );
  const header =
    table.header.length > 0 ? `table.header(${cells(table.header, true).join(', ')}), ` : '';
  const body = table.rows.flatMap((row) => cells(row, false)).join(', ');
  const markup = `#table(columns: ${String(columns)}, inset: ${String(inset)}pt, align: (${aligns.join(', ')},), ${header}${body})`;
  return size === PDF_BODY_POINTS ? markup : `#[#set text(size: ${String(size)}pt)\n${markup}]`;
}

function tablePoints(columns: number): number {
  const comfortable = LANDSCAPE_TABLE_COLUMNS - 2;
  const fitting = Math.floor((PDF_BODY_POINTS * comfortable) / columns);
  return Math.min(PDF_BODY_POINTS, Math.max(PDF_MIN_TABLE_POINTS, fitting));
}

/** A cell keeps the side of its column, and its own reading direction: "-5" would show as "5-". */
function cellContent(nodes: InlineNode[], tableRtl: boolean, letters: number): string {
  const text = inlineText(nodes);
  const isNumber = /\d/u.test(text) && !/\p{L}/u.test(text);
  const rtl = !isNumber && inlineIsRtl(nodes, tableRtl);
  const content = renderInline(nodes, letters);
  return rtl === tableRtl ? content : withDirection(content, rtl);
}

function typstAlign(align: TableAlign | undefined, rtl: boolean): string {
  if (align === TableAlign.CENTER) {
    return 'center';
  }
  return (align === TableAlign.RIGHT) === rtl ? 'left' : 'right';
}

function renderInline(nodes: InlineNode[], letters: number): string {
  return nodes.map((node) => renderInlineNode(node, letters)).join('');
}

function renderInlineNode(node: InlineNode, letters: number): string {
  switch (node.kind) {
    case InlineKind.TEXT:
      return renderText(node, letters);
    case InlineKind.LINK:
      return `#link(${typstString(node.href)})[${renderInline(node.children, letters)}]`;
    case InlineKind.BREAK:
      return '#linebreak()';
  }
}

function renderText(node: TextNode, letters: number): string {
  const text = typstString(breakableWords(node.text, letters));
  let markup = node.marks.code ? `#raw(${text})` : `#${text}`;
  if (node.marks.strike) {
    markup = `#strike[${markup}]`;
  }
  if (node.marks.italic) {
    markup = `#emph[${markup}]`;
  }
  if (node.marks.bold) {
    markup = `#strong[${markup}]`;
  }
  return markup;
}

/** A word wider than the room it has would be printed over its neighbour or off the page. */
function breakableWords(text: string, letters: number): string {
  const breakable = (word: string): string =>
    displayWidth(word) > letters ? splitByWidth(word, letters).join(WORD_BREAK) : word;
  return displayWidth(text) > letters ? text.split(' ').map(breakable).join(' ') : text;
}
