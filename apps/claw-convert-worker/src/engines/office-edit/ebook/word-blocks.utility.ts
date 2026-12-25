import type { Element } from '@xmldom/xmldom';

import { children, elements } from '../utilities/xml.utility';
import {
  BLOCK_WRAPPERS,
  CONTENTS_NAME,
  DEEPEST_HEADING,
  DEEPEST_WORD_HEADING,
  HEADING_NAME,
  LIST_LEVELS,
  RTL_LETTER,
  TITLE_LEVEL,
  TITLE_NAME,
} from './ebook.constants';
import type {
  Block,
  Cell,
  ListItem,
  ListWriter,
  ParagraphParts,
  Reading,
  WordStyle,
} from './ebook.types';
import { childElements, inlineHtml } from './word-inline.utility';
import { attribute, childValue, numberingOf, toggle } from './word-source.utility';

/** The text between the tags. */
function plain(html: string): string {
  const between = Array.from(html.matchAll(/<[^<>]*>|([^<]+|<)/gu), ([, text = '']) => text);
  return between.join('').trim();
}

/** Written only where it differs from the direction of the book. */
function directionOf(reading: Reading, properties: Element | undefined, html: string): string {
  const [letter] = /\p{L}/u.exec(plain(html).replaceAll(/&\w+;/gu, '')) ?? [];
  if (letter === undefined) {
    return '';
  }
  const isRtl = toggle(properties, 'bidi') === true || RTL_LETTER.test(letter);
  return isRtl === reading.isRtl ? '' : ` dir="${isRtl ? 'rtl' : 'ltr'}"`;
}

function headingLevel(style: WordStyle, properties: Element | undefined): number | null {
  if (TITLE_NAME.test(style.name)) {
    return TITLE_LEVEL;
  }
  const [, named] = HEADING_NAME.exec(style.name) ?? [];
  const outline = childValue(properties, 'outlineLvl') ?? style.outline ?? Number.NaN;
  const level = named === undefined ? Number(outline) + 1 : Number(named);
  return level <= DEEPEST_WORD_HEADING ? Math.min(level, DEEPEST_HEADING) : null;
}

function listItemOf(
  reading: Reading,
  style: WordStyle,
  properties: Element | undefined,
): ListItem | null {
  const own = numberingOf(properties);
  const key = own.numId ?? style.numId ?? '';
  const level = own.level ?? style.level ?? 0;
  const kind = reading.source.lists.get(`${key}:${String(level)}`);
  return kind ? { key, level, kind } : null;
}

function readParagraph(reading: Reading, node: Element): ParagraphParts | null {
  const [properties] = children(node, 'pPr');
  const styleId = childValue(properties, 'pStyle') ?? '';
  // A file without a style list still names the styles by their usual ids.
  const style = reading.source.styles.get(styleId) ?? { name: styleId };
  if (CONTENTS_NAME.test(style.name)) {
    return null;
  }
  const outer = reading.after;
  reading.after = [];
  const html = inlineHtml(reading, node).trim();
  const boxes = reading.after.join('');
  reading.after = outer;
  const text = plain(html);
  if (text === '' && !html.includes('<img')) {
    return boxes === '' ? null : { block: { html: boxes }, item: null };
  }
  const direction = directionOf(reading, properties, html);
  const level = text === '' ? null : headingLevel(style, properties);
  if (level === null) {
    return {
      block: { html: `<p${direction}>${html}</p>${boxes}` },
      item: listItemOf(reading, style, properties),
    };
  }
  reading.headingCount += 1;
  const id = `s${String(reading.headingCount)}`;
  const tag = `h${String(Math.max(level, 1))}`;
  const label = plain(html.replaceAll(/<a epub:type="noteref".*?<\/a>/gu, ''));
  return {
    block: {
      html: `<${tag} id="${id}"${direction}>${html}</${tag}>${boxes}`,
      heading: { level, id, html: label },
    },
    item: null,
  };
}

function readRow(reading: Reading, row: Element): { cells: Cell[]; isHeader: boolean } {
  const [properties] = children(row, 'trPr');
  const nodes = childElements(row).flatMap((node) =>
    node.localName === 'sdt' ? elements(node, 'tc').slice(0, 1) : [node],
  );
  const cells: Cell[] = [];
  let column = 0;
  for (const node of nodes.filter(({ localName }) => localName === 'tc')) {
    const [cell] = children(node, 'tcPr');
    const span = Math.max(1, Number(childValue(cell, 'gridSpan') ?? 1) || 1);
    const [merge] = cell ? children(cell, 'vMerge') : [];
    const isJoined = merge !== undefined && attribute(merge, 'val') !== 'restart';
    cells.push({ html: isJoined ? '' : htmlOf(reading, node), column, span, isJoined });
    column += span;
  }
  return { cells, isHeader: toggle(properties, 'tblHeader') === true };
}

function isDeletedRow(row: Element): boolean {
  return children(row, 'trPr').some((properties) => children(properties, 'del').length > 0);
}

function tableHtml(reading: Reading, table: Element): string {
  const rows = childElements(table)
    .flatMap((node) => (node.localName === 'sdt' ? elements(node, 'tr') : [node]))
    .filter((node) => node.localName === 'tr' && !isDeletedRow(node))
    .map((row) => readRow(reading, row));
  // How many rows each cell reaches down, counted from the last row up.
  const below = new Map<number, number>();
  const written: string[] = [];
  for (const { cells, isHeader } of rows.reverse()) {
    const tag = isHeader ? 'th' : 'td';
    let html = '';
    for (const cell of cells) {
      const height = (below.get(cell.column) ?? 0) + 1;
      below.set(cell.column, cell.isJoined ? height : 0);
      const wide = cell.span > 1 ? ` colspan="${String(cell.span)}"` : '';
      const tall = height > 1 ? ` rowspan="${String(height)}"` : '';
      html += cell.isJoined ? '' : `<${tag}${wide}${tall}>${cell.html}</${tag}>`;
    }
    written.push(`<tr>${html}</tr>`);
  }
  return `<table><tbody>${written.reverse().join('')}</tbody></table>`;
}

/** Paragraphs and tables in reading order, out of the wrappers Word puts around them. */
function* contentOf(container: Element): Generator<Element> {
  for (const node of childElements(container)) {
    if (node.localName === 'p' || node.localName === 'tbl') {
      yield node;
    } else if (BLOCK_WRAPPERS.has(node.localName ?? '')) {
      yield* contentOf(node);
    }
  }
}

/** The number of this item. Going back up a level starts the deeper ones again. */
function nextNumber({ counters }: Reading, { key, level, kind }: ListItem): number {
  const counter = `${key}:${String(level)}`;
  const number = (counters.get(counter) ?? kind.start - 1) + 1;
  counters.set(counter, number);
  for (let deeper = level + 1; deeper < LIST_LEVELS; deeper += 1) {
    counters.delete(`${key}:${String(deeper)}`);
  }
  return number;
}

/** Opens and closes list tags so that the items nest as Word shows them. */
function createList(reading: Reading): ListWriter {
  const open: string[] = [];
  let html = '';
  const close = (depth: number): void => {
    while (open.length > depth) {
      html += `</li></${open.pop() ?? ''}>`;
    }
  };
  return {
    add: (item, content) => {
      const { tag, type } = item.kind;
      const depth = Math.min(item.level, open.length);
      const number = nextNumber(reading, item);
      close(depth + 1);
      if (open.length > depth && open.at(-1) === tag) {
        html += '</li>';
      } else {
        close(depth);
        const start = tag === 'ol' && number > 1 ? ` start="${String(number)}"` : '';
        html += `<${tag}${type && ` type="${type}"`}${start}>`;
        open.push(tag);
      }
      html += `<li>${content}`;
    },
    end: () => {
      close(0);
      return html;
    },
  };
}

/** The top-level blocks of a container; a whole list is one block. */
export function* blocksOf(reading: Reading, container: Element): Generator<Block> {
  let list: ListWriter | null = null;
  for (const node of contentOf(container)) {
    const read =
      node.localName === 'p'
        ? readParagraph(reading, node)
        : { block: { html: tableHtml(reading, node) }, item: null };
    if (read?.item) {
      list ??= createList(reading);
      list.add(read.item, read.block.html);
    } else if (read) {
      if (list) {
        yield { html: list.end() };
        list = null;
      }
      yield read.block;
    }
  }
  if (list) {
    yield { html: list.end() };
  }
}

export function htmlOf(reading: Reading, container: Element): string {
  return [...blocksOf(reading, container)].map(({ html }) => html).join('');
}
