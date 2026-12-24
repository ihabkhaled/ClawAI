import { BlockKind, InlineKind, TableAlign } from '../../file-generation/enums/document-node.enum';
import type {
  DocumentBlock,
  InlineNode,
  ListBlock,
  TableBlock,
  TextNode,
} from '../../file-generation/types/markdown-document.types';
import { blockIsRtl, inlineIsRtl } from '../../file-generation/utilities/markdown-document.utility';
import type { OdtPlace } from '../types/niche.types';
import { cleanText } from './text.utility';
import { escapeXml } from './xml.utility';

function direction(rtl: boolean): string {
  return rtl ? 'rl' : 'lr';
}

/** Spaces and tabs as ODF elements, or a viewer would collapse them. */
function odtText(text: string): string {
  return escapeXml(cleanText(text))
    .replaceAll('\n', '<text:line-break/>')
    .replaceAll('\t', '<text:tab/>')
    .replaceAll(/^ | {2,}/gu, (run) => `<text:s text:c="${String(run.length)}"/>`);
}

function odtSpan({ text, marks }: TextNode): string {
  const names = [marks.bold && 'b', marks.italic && 'i', marks.strike && 's', marks.code && 'c'];
  const style = names.filter(Boolean).join('');
  return style === ''
    ? odtText(text)
    : `<text:span text:style-name="T${style}">${odtText(text)}</text:span>`;
}

function odtInline(nodes: readonly InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case InlineKind.TEXT:
          return odtSpan(node);
        case InlineKind.BREAK:
          return '<text:line-break/>';
        case InlineKind.LINK:
          return `<text:a xlink:type="simple" xlink:href="${escapeXml(node.href)}">${odtInline(node.children)}</text:a>`;
      }
    })
    .join('');
}

function paragraph(style: string, rtl: boolean, content: string): string {
  return `<text:p text:style-name="${style}-${direction(rtl)}">${content}</text:p>`;
}

function odtList(list: ListBlock, place: OdtPlace): string {
  const items = list.items.map((blocks, index) => {
    const start = list.ordered && index === 0 ? ` text:start-value="${String(list.start)}"` : '';
    const inner = odtBlocks(blocks, { ...place, paragraph: 'Item', inList: true });
    return `<text:list-item${start}>${inner || paragraph('Item', place.rtl, '')}</text:list-item>`;
  });
  return `<text:list text:style-name="${list.ordered ? 'Number' : 'Bullet'}">${items.join('')}</text:list>`;
}

function inBold(nodes: readonly InlineNode[]): InlineNode[] {
  return nodes.map((node) => {
    if (node.kind === InlineKind.TEXT) {
      return { ...node, marks: { ...node.marks, bold: true } };
    }
    return node.kind === InlineKind.LINK ? { ...node, children: inBold(node.children) } : node;
  });
}

function odtTable(table: TableBlock, place: OdtPlace): string {
  const rtl = blockIsRtl(table, place.rtl);
  const rows = [table.header.map((cell) => inBold(cell)), ...table.rows];
  // ODF has no table inside a list, so there the rows are lines.
  if (place.inList) {
    return rows
      .map((row) => paragraph('Item', rtl, row.map((cell) => odtInline(cell)).join('<text:tab/>')))
      .join('');
  }
  const [head = '', ...body] = rows.map((row) => {
    const cells = row.map((cell, column) => {
      const style = `Cell${table.aligns.at(column) ?? TableAlign.NONE}`;
      const content = paragraph(style, inlineIsRtl(cell, rtl), odtInline(cell));
      return `<table:table-cell table:style-name="Cell" office:value-type="string">${content}</table:table-cell>`;
    });
    return `<table:table-row>${cells.join('')}</table:table-row>`;
  });
  return (
    `<table:table table:style-name="Table-${direction(rtl)}">` +
    `<table:table-column table:number-columns-repeated="${String(table.header.length)}"/>` +
    `<table:table-header-rows>${head}</table:table-header-rows>${body.join('')}</table:table>`
  );
}

function odtBlock(block: DocumentBlock, place: OdtPlace): string {
  const rtl = blockIsRtl(block, place.rtl);
  switch (block.kind) {
    case BlockKind.HEADING: {
      const level = String(block.level);
      const style = `Heading${level}-${direction(rtl)}`;
      return `<text:h text:style-name="${style}" text:outline-level="${level}">${odtInline(block.content)}</text:h>`;
    }
    case BlockKind.PARAGRAPH:
      return paragraph(place.paragraph, rtl, odtInline(block.content));
    case BlockKind.LIST:
      return odtList(block, { ...place, rtl });
    case BlockKind.QUOTE:
      return odtBlocks(block.blocks, { ...place, paragraph: 'Quote' });
    case BlockKind.CODE:
      return block.text
        .split('\n')
        .map((line) => paragraph('Code', false, odtText(line)))
        .join('');
    case BlockKind.TABLE:
      return odtTable(block, place);
    case BlockKind.RULE:
      return paragraph('Rule', rtl, '');
  }
}

/** The body of an ODT file. Styles are the ones `odt-styles.constants.ts` names. */
export function odtBlocks(blocks: readonly DocumentBlock[], place: OdtPlace): string {
  return blocks.map((block) => odtBlock(block, place)).join('');
}
