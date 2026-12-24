import PptxGenJS from 'pptxgenjs';

import { LimitUnit } from '../../../common/enums';
import {
  PPTX_BODY,
  PPTX_CODE,
  PPTX_LETTER_RATIO,
  PPTX_LINE_RATIO,
  PPTX_MONO_FONT,
  PPTX_ROW_PADDING_LINES,
  PPTX_SMALL_TABLE_COLUMNS,
  PPTX_SMALLEST_TITLE,
  PPTX_TABLE,
  PPTX_TITLE_FONT,
  PPTX_TITLE_SIZES,
  PPTX_TITLE_SLIDE_LETTERS,
} from '../constants/document-render.constants';
import { BlockKind } from '../enums/document-node.enum';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { FileRenderError } from '../errors/file-render.error';
import type { FileRenderLimits } from '../types/file-render.types';
import type { DocumentBlock, DocumentMeta } from '../types/markdown-document.types';
import type { SlideLine, SlidePart, SlideSpec } from '../types/office-document.types';
import { tableRows } from './document-table.utility';
import { defaultFileRenderLimits } from './file-render-limits.utility';
import { blockIsRtl, inlineText, isRightToLeft } from './markdown-document.utility';
import { displayWidth, splitByWidth, wrappedLines } from './text-width.utility';

/**
 * The answer as a slide deck (F3b, ADR-108). The first heading is the title
 * slide, and every later heading starts a slide, even one with nothing under
 * it (a section divider or "Thank you"). Long text, tables and code continue
 * on numbered slides. A deck over the slide cap is refused, never cut.
 */
export async function buildDeck(
  blocks: DocumentBlock[],
  meta: DocumentMeta,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> {
  const specs = slidesFor(blocks, meta, limits);
  if (specs.length + 1 > limits.deckMaxSlides) {
    throw new FileRenderError(
      FileRenderErrorCode.LIMIT_EXCEEDED,
      `A presentation can hold at most ${String(limits.deckMaxSlides)} slides. No file was made.`,
      { limit: limits.deckMaxSlides, got: specs.length + 1, what: LimitUnit.SLIDES },
    );
  }
  const deck = new PptxGenJS();
  deck.layout = 'LAYOUT_WIDE';
  deck.title = meta.title;
  deck.author = 'ClawAI';

  const language = meta.language === null ? {} : { lang: meta.language };
  const title = deck.addSlide();
  title.addText(meta.title, {
    x: 0.6,
    y: 2.6,
    w: 12.1,
    h: 1.6,
    fontFace: PPTX_TITLE_FONT,
    fontSize: displayWidth(meta.title) > PPTX_TITLE_SLIDE_LETTERS ? 28 : 40,
    bold: true,
    ...directionOf(isRightToLeft(meta.title)),
    ...language,
  });

  for (const spec of specs) {
    addSlide(deck, spec, language);
  }
  const output = await deck.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(output) ? output : Buffer.from(String(output));
}

/** The slides after the title slide, split so none overflows. */
export function slidesFor(
  blocks: DocumentBlock[],
  meta: DocumentMeta,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): SlideSpec[] {
  const slides: SlideSpec[] = [];
  let current: SlideSpec | null = null;
  let sawTitleHeading = false;
  const open = (heading: string, rtl: boolean): SlideSpec => {
    const slide: SlideSpec = { title: heading, lines: [], table: null, code: null, rtl };
    slides.push(slide);
    return slide;
  };
  const next = (): SlideSpec => open(current?.title ?? meta.title, meta.rtl);

  for (const block of blocks) {
    if (block.kind === BlockKind.HEADING) {
      const heading = inlineText(block.content).trim();
      // The document's own title is already the title slide.
      if (!sawTitleHeading && heading === meta.title) {
        sawTitleHeading = true;
        continue;
      }
      current = open(heading, blockIsRtl(block, meta.rtl));
      continue;
    }
    for (const part of partsOf(block, 0, meta.rtl)) {
      if (Array.isArray(part)) {
        current = takesLines(current) ? current : next();
        for (const line of part) {
          current.lines.push(line);
        }
      } else {
        // A table or code block takes the empty slide its heading opened, else its own.
        current = isEmptySlide(current) ? current : next();
        current.table = part.table;
        current.code = part.code;
        current.rtl = part.rtl;
      }
    }
  }
  return slides.flatMap((slide) => splitOverflow(slide, limits));
}

function takesLines(slide: SlideSpec | null): slide is SlideSpec {
  return slide?.table === null && slide.code === null;
}

function isEmptySlide(slide: SlideSpec | null): slide is SlideSpec {
  return slide?.lines.length === 0 && slide.table === null && slide.code === null;
}

/**
 * A block as runs of lines, with every table and code block in it, also those inside a list or a
 * quote, as a part of its own: they get their own slide.
 */
function partsOf(block: DocumentBlock, level: number, rtl: boolean): SlidePart[] {
  switch (block.kind) {
    case BlockKind.HEADING:
    case BlockKind.PARAGRAPH: {
      const [first = '', ...rest] = inlineText(block.content).split('\n');
      const line: SlideLine = {
        text: first,
        level,
        bold: block.kind === BlockKind.HEADING,
        rtl: blockIsRtl(block, rtl),
        number: null,
        continues: false,
      };
      return [[line, ...rest.map((text) => ({ ...line, text, continues: true }))]];
    }
    case BlockKind.LIST:
      return joinLines(
        block.items.flatMap((item, index) => itemParts(item, block, index, level + 1, rtl)),
      );
    case BlockKind.QUOTE:
      return joinLines(block.blocks.flatMap((child) => partsOf(child, level, rtl)));
    case BlockKind.TABLE:
      return [{ table: tableRows(block), code: null, rtl: blockIsRtl(block, rtl) }];
    case BlockKind.CODE:
      return [{ table: null, code: block.text, rtl }];
    case BlockKind.RULE:
      return [];
  }
}

/** The number stands at the item's first line; its later paragraphs go on under it. */
function itemParts(
  item: DocumentBlock[],
  { ordered, start }: Extract<DocumentBlock, { kind: BlockKind.LIST }>,
  index: number,
  level: number,
  rtl: boolean,
): SlidePart[] {
  return item.flatMap((child, position) => {
    const isParagraph = child.kind === BlockKind.PARAGRAPH;
    return partsOf(child, level, rtl).map((part) =>
      Array.isArray(part) && isParagraph
        ? part.map((line) => ({
            ...line,
            number: ordered ? start + index : null,
            continues: line.continues || position > 0,
          }))
        : part,
    );
  });
}

function joinLines(parts: SlidePart[]): SlidePart[] {
  const joined: SlidePart[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (Array.isArray(part) && Array.isArray(last)) {
      for (const line of part) {
        last.push(line);
      }
    } else {
      joined.push(Array.isArray(part) ? [...part] : part);
    }
  }
  return joined;
}

function splitOverflow(slide: SlideSpec, limits: FileRenderLimits): SlideSpec[] {
  // A number, not a word: the deck may be in any language.
  return slideParts(slide, limits).map((part, index) =>
    index === 0 ? part : { ...part, title: `${part.title} (${String(index + 1)})` },
  );
}

function slideParts(slide: SlideSpec, limits: FileRenderLimits): SlideSpec[] {
  if (slide.table !== null) {
    return tableParts(slide, slide.table, limits.deckMaxTableRowsPerSlide);
  }
  if (slide.code !== null) {
    const lines = slide.code.split('\n');
    const height = (line: string): number => wrappedLines(line, PPTX_CODE.letters);
    return fill(lines, limits.deckMaxCodeLinesPerSlide, PPTX_CODE.lines, height).map((group) => ({
      ...slide,
      code: group.join('\n'),
    }));
  }
  return lineGroups(slide.lines, limits).map((lines) => ({ ...slide, lines }));
}

/** A long table goes on with its header repeated; a row taller than a slide goes on too. */
function tableParts(slide: SlideSpec, table: string[][], maxRows: number): SlideSpec[] {
  const [header = [], ...rows] = table;
  const size = tableTextSize(header.length);
  const letters = Math.floor(PPTX_TABLE.width / header.length / (size * PPTX_LETTER_RATIO)) - 2;
  const height = (row: string[]): number =>
    row.reduce((most, cell) => Math.max(most, wrappedLines(cell, letters)), 1) +
    PPTX_ROW_PADDING_LINES;
  const room = PPTX_TABLE.height / (size * PPTX_LINE_RATIO) - height(header);
  const maxLines = Math.max(1, Math.floor(room - PPTX_ROW_PADDING_LINES));
  const fitting = rows.flatMap((row) => splitRow(row, letters, maxLines));
  return fill(fitting, maxRows, room, height).map((group) => ({
    ...slide,
    table: [header, ...group],
  }));
}

/** One row, or as many as its longest cell needs. */
function splitRow(row: string[], letters: number, maxLines: number): string[][] {
  if (row.every((cell) => wrappedLines(cell, letters) <= maxLines)) {
    return [row];
  }
  const cells = row.map((cell) => splitByWidth(cell.replaceAll('\n', ' '), letters * maxLines));
  const count = cells.reduce((most, parts) => Math.max(most, parts.length), 1);
  return Array.from({ length: count }, (_, index) => cells.map((parts) => parts.at(index) ?? ''));
}

function tableTextSize(columns: number): number {
  return columns < PPTX_SMALL_TABLE_COLUMNS ? PPTX_TABLE.size : PPTX_TABLE.smallSize;
}

/**
 * Items in groups of at most `maxItems` that take at most `room`. At least one group, so a heading
 * with nothing under it keeps its slide.
 */
function fill<T>(items: T[], maxItems: number, room: number, height: (item: T) => number): T[][] {
  const groups: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const group = groups.at(-1) ?? [];
    const size = height(item);
    if (group.length > 0 && (group.length >= maxItems || used + size > room)) {
      groups.push([item]);
      used = size;
    } else {
      group.push(item);
      used += size;
    }
  }
  return groups;
}

function lineGroups(lines: SlideLine[], limits: FileRenderLimits): SlideLine[][] {
  const { deckMaxCharsPerSlide, deckMaxLinesPerSlide } = limits;
  // Letters stand for both limits: a line of text costs at least a whole line of the box.
  const height = ({ text }: SlideLine): number =>
    Math.max(
      displayWidth(text) / deckMaxCharsPerSlide,
      wrappedLines(text, PPTX_BODY.letters) / PPTX_BODY.lines,
    );
  const fitting = lines.flatMap((line) =>
    splitByWidth(line.text, deckMaxCharsPerSlide).map((text, index) => ({
      ...line,
      text,
      continues: line.continues || index > 0,
    })),
  );
  return fill(fitting, deckMaxLinesPerSlide, 1, height);
}

function titleSize(title: string): number {
  const width = displayWidth(title);
  return PPTX_TITLE_SIZES.find(([letters]) => width <= letters)?.[1] ?? PPTX_SMALLEST_TITLE;
}

function directionOf(rtl: boolean): { align: 'left' | 'right'; rtlMode: boolean } {
  return { align: rtl ? 'right' : 'left', rtlMode: rtl };
}

function bulletOf({ level, number }: SlideLine): PptxGenJS.TextPropsOptions['bullet'] {
  if (level === 0) {
    return false;
  }
  return number === null ? { indent: 18 } : { type: 'number', numberStartAt: number, indent: 24 };
}

function addSlide(deck: PptxGenJS, spec: SlideSpec, language: { lang?: string }): void {
  const slide = deck.addSlide();
  slide.addText(spec.title, {
    x: 0.5,
    y: 0.3,
    w: 12.3,
    h: 0.9,
    fontFace: PPTX_TITLE_FONT,
    fontSize: titleSize(spec.title),
    bold: true,
    ...directionOf(isRightToLeft(spec.title)),
    ...language,
  });
  if (spec.table !== null) {
    addTable(slide, spec.table, spec.rtl, language);
  } else if (spec.code !== null) {
    slide.addText(spec.code, {
      x: 0.5,
      y: 1.4,
      w: 12.3,
      h: 5.6,
      fontFace: PPTX_MONO_FONT,
      fontSize: 14,
      valign: 'top',
      fill: { color: 'F2F2F2' },
    });
  } else if (spec.lines.length > 0) {
    slide.addText(
      spec.lines.map((line, index) => ({
        text: line.text,
        options: {
          bullet: bulletOf(line),
          indentLevel: Math.max(line.level - 1, 0),
          bold: line.bold,
          softBreakBefore: line.continues && index > 0,
          breakLine: spec.lines.at(index + 1)?.continues !== true,
          // On each paragraph: PowerPoint reads no direction from the box around them.
          ...directionOf(line.rtl),
          ...language,
        },
      })),
      {
        x: 0.5,
        y: 1.4,
        w: 12.3,
        h: 5.6,
        fontFace: PPTX_TITLE_FONT,
        fontSize: 20,
        valign: 'top',
      },
    );
  }
}

function addTable(
  slide: PptxGenJS.Slide,
  rows: string[][],
  rtl: boolean,
  language: { lang?: string },
): void {
  slide.addTable(
    rows.map((row, index) =>
      // A right-to-left table has its first column on the right.
      (rtl ? [...row].reverse() : row).map((text) => ({
        text,
        options: {
          bold: index === 0,
          align: rtl ? ('right' as const) : ('left' as const),
          rtlMode: isRightToLeft(text),
          fill: { color: index === 0 ? 'E7E6E6' : 'FFFFFF' },
          ...language,
        },
      })),
    ),
    {
      x: 0.5,
      y: 1.4,
      w: 12.3,
      fontFace: PPTX_TITLE_FONT,
      fontSize: tableTextSize(rows[0]?.length ?? 1),
      border: { type: 'solid', pt: 0.5, color: 'BFBFBF' },
    },
  );
}
