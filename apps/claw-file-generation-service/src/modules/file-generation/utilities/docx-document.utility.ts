import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  type FileChild,
  HeadingLevel,
  type INumberingOptions,
  type IRunStylePropertiesOptions,
  type ISectionPropertiesOptions,
  LevelFormat,
  PageOrientation,
  Paragraph,
  type ParagraphChild,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

import {
  DOCX_BODY_FONT,
  DOCX_BODY_SIZE,
  DOCX_CODE_SHADING,
  DOCX_INDENT,
  DOCX_LANGUAGES,
  DOCX_MIN_TABLE_SIZE,
  DOCX_MONO_FONT,
  DOCX_NUMBERING_REFERENCE,
  DOCX_PAGE,
  DOCX_SPACING,
  DOCX_TABLE_HEADER_SHADING,
  LANDSCAPE_TABLE_COLUMNS,
} from '../constants/document-render.constants';
import { BlockKind, InlineKind, TableAlign } from '../enums/document-node.enum';
import type { DocxBlockContext, DocxNumbering } from '../types/docx.types';
import type {
  CodeBlock,
  DocumentBlock,
  DocumentMeta,
  InlineNode,
  TableBlock,
} from '../types/markdown-document.types';
import { columnsOf, hasWideTable } from './document-table.utility';
import { blockIsRtl, inlineIsRtl, inlineText } from './markdown-document.utility';

/**
 * The blocks as a Word document (F3, ADR-107).
 *
 * It used to write each line as a plain paragraph, so `**bold**`, tables and
 * code fences reached Word as raw Markdown. Now headings, emphasis, links,
 * lists, tables, code and quotes are real Word structures, and right-to-left
 * paragraphs are marked bidirectional so Word lays them out right to left.
 */
export function renderDocxDocument(blocks: DocumentBlock[], meta: DocumentMeta): Document {
  const numbering: DocxNumbering = { nextInstance: 1, starts: new Set() };
  const context: DocxBlockContext = { listLevel: -1, marker: null, quote: false, rtl: meta.rtl };
  const children = renderBlocks(blocks, context, numbering);
  return new Document({
    title: meta.title,
    creator: 'ClawAI',
    styles: {
      default: {
        document: {
          run: { size: DOCX_BODY_SIZE, ...bodyFont(meta.language) },
          paragraph: { spacing: { after: DOCX_SPACING.paragraph } },
        },
      },
    },
    numbering: { config: [...numbering.starts].map(numberingConfig) },
    sections: [{ properties: pageOf(blocks), children }],
  });
}

/** Word's own font where it has the letters, and a named one where it does not. */
function bodyFont(language: string | null): IRunStylePropertiesOptions {
  const locale = DOCX_LANGUAGES.get(language ?? '');
  if (locale === undefined) {
    return { font: DOCX_BODY_FONT };
  }
  const { tag, eastAsia = DOCX_BODY_FONT, complex = DOCX_BODY_FONT } = locale;
  return {
    font: { ascii: DOCX_BODY_FONT, hAnsi: DOCX_BODY_FONT, eastAsia, cs: complex },
    language: {
      value: tag,
      ...(locale.eastAsia === undefined ? {} : { eastAsia: tag }),
      ...(locale.complex === undefined ? {} : { bidirectional: tag }),
    },
  };
}

function pageOf(blocks: DocumentBlock[]): ISectionPropertiesOptions {
  const orientation = hasWideTable(blocks) ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT;
  return { page: { size: { ...DOCX_PAGE, orientation } } };
}

/** The numbering of the lists that begin at `start`: "4. fourth" stays 4. */
function numberingConfig(start: number): INumberingOptions['config'][number] {
  return {
    reference: numberingReference(start),
    levels: Array.from({ length: 9 }, (_, level) => ({
      level,
      start,
      format: LevelFormat.DECIMAL,
      text: `%${String(level + 1)}.`,
      alignment: AlignmentType.START,
      style: { paragraph: { indent: { left: DOCX_INDENT * (level + 1), hanging: 360 } } },
    })),
  };
}

function numberingReference(start: number): string {
  return `${DOCX_NUMBERING_REFERENCE}-${String(start)}`;
}

function renderBlocks(
  blocks: DocumentBlock[],
  context: DocxBlockContext,
  numbering: DocxNumbering,
): FileChild[] {
  return blocks.flatMap((block) => renderBlock(block, context, numbering));
}

function renderBlock(
  block: DocumentBlock,
  context: DocxBlockContext,
  numbering: DocxNumbering,
): FileChild[] {
  switch (block.kind) {
    case BlockKind.HEADING: {
      const rtl = blockIsRtl(block, context.rtl);
      return [
        new Paragraph({
          heading: headingLevel(block.level),
          bidirectional: rtl,
          keepNext: true,
          spacing: { before: DOCX_SPACING.headingBefore, after: DOCX_SPACING.paragraph },
          children: renderInline(block.content, rtl),
        }),
      ];
    }
    case BlockKind.PARAGRAPH: {
      const rtl = blockIsRtl(block, context.rtl);
      return [paragraph(renderInline(block.content, rtl), context, rtl)];
    }
    case BlockKind.LIST:
      return renderList(block, context, numbering);
    case BlockKind.CODE:
      return [codeParagraph(block, context)];
    case BlockKind.QUOTE:
      return renderBlocks(block.blocks, { ...context, quote: true }, numbering);
    case BlockKind.TABLE:
      // The empty line keeps two tables apart; Word joins tables that touch.
      return [renderTable(block, context.rtl), new Paragraph({ children: [] })];
    case BlockKind.RULE:
      return [
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BFBFBF', space: 1 } },
          children: [],
        }),
      ];
  }
}

/** Only the first paragraph of an item has the number; the rest of the item lines up under it. */
function renderList(
  list: Extract<DocumentBlock, { kind: BlockKind.LIST }>,
  context: DocxBlockContext,
  numbering: DocxNumbering,
): FileChild[] {
  const { ordered, start } = list;
  const marker = { ordered, start, instance: numbering.nextInstance };
  numbering.nextInstance += 1;
  if (ordered) {
    numbering.starts.add(start);
  }
  const later: DocxBlockContext = { ...context, listLevel: context.listLevel + 1, marker: null };
  const first: DocxBlockContext = { ...later, marker };
  return list.items.flatMap((item) => {
    const [head, ...rest] = item;
    if (head?.kind === BlockKind.PARAGRAPH) {
      return [...renderBlock(head, first, numbering), ...renderBlocks(rest, later, numbering)];
    }
    return [
      paragraph([], first, blockIsRtl(list, context.rtl)),
      ...renderBlocks(item, later, numbering),
    ];
  });
}

/** A body paragraph, as a list item or a quote line when the context says so. */
function paragraph(children: ParagraphChild[], context: DocxBlockContext, rtl: boolean): Paragraph {
  const { listLevel, marker, quote } = context;
  const level = Math.min(Math.max(listLevel, 0), 8);
  const side = { style: BorderStyle.SINGLE, size: 12, color: 'BFBFBF', space: 8 };
  return new Paragraph({
    children,
    bidirectional: rtl,
    ...(listLevel >= 0 ? { spacing: { after: DOCX_SPACING.list } } : {}),
    ...(marker?.ordered === false ? { bullet: { level } } : {}),
    ...(marker?.ordered === true
      ? {
          numbering: {
            reference: numberingReference(marker.start),
            level,
            instance: marker.instance,
          },
        }
      : {}),
    ...(marker === null ? { indent: { left: indentOf(context) } } : {}),
    // The bar stands on the side the text starts from.
    ...(quote ? { border: rtl ? { right: side } : { left: side } } : {}),
  });
}

function indentOf({ listLevel, quote }: DocxBlockContext): number {
  return DOCX_INDENT * (listLevel + 1 + (quote ? 1 : 0));
}

function codeParagraph(block: CodeBlock, context: DocxBlockContext): Paragraph {
  return new Paragraph({
    indent: { left: indentOf(context) },
    shading: { type: ShadingType.CLEAR, fill: DOCX_CODE_SHADING, color: 'auto' },
    children: block.text
      .split('\n')
      .map(
        (line, index) =>
          new TextRun({ text: line, font: DOCX_MONO_FONT, break: index > 0 ? 1 : 0 }),
      ),
  });
}

function renderTable(table: TableBlock, documentRtl: boolean): Table {
  const columns = columnsOf(table);
  const tableRtl = blockIsRtl(table, documentRtl);
  const size = tableTextSize(columns);
  const row = (cells: InlineNode[][], header: boolean): TableRow =>
    new TableRow({
      tableHeader: header,
      children: Array.from({ length: columns }, (_, index) => {
        const content = cells.at(index) ?? [];
        // A number is always read left to right: "-5" would show as "5-".
        const isNumber = /\d/u.test(inlineText(content)) && !/\p{L}/u.test(inlineText(content));
        const rtl = !isNumber && inlineIsRtl(content, tableRtl);
        return new TableCell({
          ...(header
            ? {
                shading: {
                  type: ShadingType.CLEAR,
                  fill: DOCX_TABLE_HEADER_SHADING,
                  color: 'auto',
                },
              }
            : {}),
          children: [
            new Paragraph({
              bidirectional: rtl,
              spacing: { before: DOCX_SPACING.cell, after: DOCX_SPACING.cell },
              alignment: docxAlign(table.aligns.at(index), rtl !== tableRtl),
              children: renderInline(content, rtl, { bold: header, size }),
            }),
          ],
        });
      }),
    });
  return new Table({
    ...(tableRtl ? { visuallyRightToLeft: true } : {}),
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ...(table.header.length > 0 ? [row(table.header, true)] : []),
      ...table.rows.map((cells) => row(cells, false)),
    ],
  });
}

/** Smaller print for a table with many columns, or its words break in the middle. */
function tableTextSize(columns: number): number {
  const fitting = Math.floor((DOCX_BODY_SIZE * LANDSCAPE_TABLE_COLUMNS) / columns);
  return Math.min(DOCX_BODY_SIZE, Math.max(DOCX_MIN_TABLE_SIZE, fitting));
}

function headingLevel(level: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  switch (level) {
    case 1:
      return HeadingLevel.HEADING_1;
    case 2:
      return HeadingLevel.HEADING_2;
    case 3:
      return HeadingLevel.HEADING_3;
    case 4:
      return HeadingLevel.HEADING_4;
    case 5:
      return HeadingLevel.HEADING_5;
    default:
      return HeadingLevel.HEADING_6;
  }
}

/** `flipped`: the cell reads against its table, whose side its column keeps. */
function docxAlign(
  align: TableAlign | undefined,
  flipped: boolean,
): (typeof AlignmentType)[keyof typeof AlignmentType] {
  if (align === TableAlign.CENTER) {
    return AlignmentType.CENTER;
  }
  return (align === TableAlign.RIGHT) === flipped ? AlignmentType.START : AlignmentType.END;
}

function renderInline(
  nodes: InlineNode[],
  rtl: boolean,
  look: { bold?: boolean; size?: number } = {},
): ParagraphChild[] {
  return nodes.flatMap((node): ParagraphChild[] => {
    switch (node.kind) {
      case InlineKind.TEXT:
        return [
          new TextRun({
            text: node.text,
            bold: look.bold === true || node.marks.bold,
            italics: node.marks.italic,
            strike: node.marks.strike,
            rightToLeft: rtl,
            ...(look.size === undefined ? {} : { size: look.size }),
            ...(node.marks.code
              ? {
                  font: DOCX_MONO_FONT,
                  shading: { type: ShadingType.CLEAR, fill: DOCX_CODE_SHADING, color: 'auto' },
                }
              : {}),
          }),
        ];
      case InlineKind.LINK:
        return [
          new ExternalHyperlink({
            link: node.href,
            children: renderInline(node.children, rtl, look),
          }),
        ];
      case InlineKind.BREAK:
        return [new TextRun({ text: '', break: 1 })];
    }
  });
}
