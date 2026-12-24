import { BlockKind, InlineKind, TableAlign } from '../../file-generation/enums/document-node.enum';
import type {
  DocumentBlock,
  InlineNode,
  ListBlock,
  TableBlock,
  TextNode,
} from '../../file-generation/types/markdown-document.types';
import { blockIsRtl, inlineIsRtl } from '../../file-generation/utilities/markdown-document.utility';
import { HEADING_POINTS } from '../constants/odt-styles.constants';
import {
  RTF_CELL_ALIGN,
  RTF_INDENT,
  RTF_PARAGRAPH_GAP,
  RTF_TEXT_WIDTH,
} from '../constants/rtf.constants';
import type { RtfPlace } from '../types/niche.types';
import { cleanText } from './text.utility';

export function escapeRtf(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    const char = value.charAt(index);
    if (char === '\\' || char === '{' || char === '}') {
      out += `\\${char}`;
    } else if (char === '\t') {
      out += String.raw`\tab `;
    } else if (char === '\n') {
      out += String.raw`\line `;
    } else if (code < 128) {
      out += char;
    } else {
      // One UTF-16 unit per \u, as a signed 16-bit number.
      out += `\\u${String(code > 32_767 ? code - 65_536 : code)}?`;
    }
  }
  return out;
}

/**
 * Marks for both kinds of letters. The run is read as what the last of the two words says; readers
 * differ in which of the marks before and after it they take, so each gets all of them.
 */
function marked(words: string, rtl: boolean, content: string): string {
  const [other, own] = rtl
    ? [String.raw`\ltrch`, String.raw`\rtlch`]
    : [String.raw`\rtlch`, String.raw`\ltrch`];
  return `{${other}${words}${own}${words} ${content}}`;
}

function rtfSpan({ text, marks }: TextNode, rtl: boolean): string {
  const words = [
    marks.bold && String.raw`\b\ab`,
    marks.italic && String.raw`\i\ai`,
    marks.strike && String.raw`\strike`,
    marks.code && String.raw`\f1\af1`,
  ]
    .filter(Boolean)
    .join('');
  const value = escapeRtf(cleanText(text));
  return words === '' ? value : marked(words, rtl, value);
}

function rtfInline(nodes: readonly InlineNode[], rtl: boolean): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case InlineKind.TEXT:
          return rtfSpan(node, rtl);
        case InlineKind.BREAK:
          return String.raw`\line `;
        case InlineKind.LINK: {
          const target = escapeRtf(node.href.replaceAll('"', '%22'));
          return `{\\field{\\*\\fldinst HYPERLINK "${target}"}{\\fldrslt {\\ul\\cf1 ${rtfInline(node.children, rtl)}}}}`;
        }
      }
    })
    .join('');
}

/** Paragraph settings; indents are given for the side the text starts at. */
function layout(place: RtfPlace, hanging = false): string {
  const direction = place.rtl ? String.raw`\rtlpar\qr\rtlch` : String.raw`\ltrpar\ql\ltrch`;
  const start = String(place.indent);
  const sides = place.rtl ? `\\ri${start}\\lin${start}` : `\\li${start}\\lin${start}`;
  const first = hanging ? `\\fi-${String(RTF_INDENT)}\\tx${start}` : '';
  return `\\pard${sides}${first}\\sa${String(place.spaceAfter)}${direction}`;
}

function paragraph(content: string, place: RtfPlace, words = ''): string {
  const marker = place.marker === '' ? '' : `${escapeRtf(place.marker)}\\tab `;
  return `${layout(place, marker !== '')}${words} ${marker}${content}\\par`;
}

function rtfList(list: ListBlock, place: RtfPlace): string[] {
  const inner = { ...place, indent: place.indent + RTF_INDENT, spaceAfter: RTF_PARAGRAPH_GAP / 2 };
  return list.items.flatMap((blocks, index) => {
    const marker = list.ordered ? `${String(list.start + index)}.` : '•';
    const [first, ...rest] = blocks;
    const opens =
      first?.kind === BlockKind.PARAGRAPH || first?.kind === BlockKind.HEADING
        ? rtfBlock(first, { ...inner, marker })
        : [paragraph('', { ...inner, marker }), ...(first ? rtfBlock(first, inner) : [])];
    return [...opens, ...rest.flatMap((block) => rtfBlock(block, inner))];
  });
}

function rtfTable(table: TableBlock, place: RtfPlace): string[] {
  const rtl = blockIsRtl(table, place.rtl);
  const width = Math.floor((RTF_TEXT_WIDTH - place.indent) / table.header.length);
  const borders = ['t', 'l', 'b', 'r'].map((side) => `\\clbrdr${side}\\brdrs\\brdrw10`).join('');
  const edges = table.header.map((_, column) => {
    return `${borders}\\cellx${String(place.indent + width * (column + 1))}`;
  });
  const row = (cells: readonly InlineNode[][], isHeader: boolean): string => {
    const content = cells.map((cell, column) => {
      const side = RTF_CELL_ALIGN[table.aligns.at(column) ?? TableAlign.NONE];
      const cellPlace = {
        ...place,
        rtl: inlineIsRtl(cell, rtl),
        indent: 0,
        marker: '',
        spaceAfter: 0,
      };
      const words = rtfInline(cell, cellPlace.rtl);
      const text = isHeader ? marked(String.raw`\b\ab`, cellPlace.rtl, words) : words;
      return `${layout(cellPlace)}${side}\\intbl ${text}\\cell`;
    });
    const start = `\\trowd\\trgaph80\\trleft${String(place.indent)}${rtl ? String.raw`\rtlrow` : ''}`;
    return `${start}${isHeader ? String.raw`\trhdr` : ''}${edges.join('')}\n${content.join('\n')}\n\\row`;
  };
  return [
    row(table.header, true),
    ...table.rows.map((cells) => row(cells, false)),
    paragraph('', { ...place, marker: '', spaceAfter: 0 }),
  ];
}

function rtfBlock(block: DocumentBlock, outer: RtfPlace): string[] {
  const place = { ...outer, rtl: blockIsRtl(block, outer.rtl) };
  switch (block.kind) {
    case BlockKind.HEADING: {
      const size = String((HEADING_POINTS.at(block.level - 1) ?? 12) * 2);
      const words = `\\sb${String(RTF_PARAGRAPH_GAP)}\\keepn\\outlinelevel${String(block.level - 1)}`;
      const marks = `\\b\\ab\\fs${size}\\afs${size}`;
      const content = marked(marks, place.rtl, rtfInline(block.content, place.rtl));
      return [paragraph(content, place, words)];
    }
    case BlockKind.PARAGRAPH:
      return [paragraph(rtfInline(block.content, place.rtl), place)];
    case BlockKind.LIST:
      return rtfList(block, { ...place, marker: '' });
    case BlockKind.QUOTE:
      return block.blocks.flatMap((inner) =>
        rtfBlock(inner, { ...place, indent: place.indent + RTF_INDENT }),
      );
    case BlockKind.CODE:
      return [
        paragraph(`{\\f1\\af1\\fs20 ${escapeRtf(cleanText(block.text))}}`, {
          ...place,
          rtl: false,
        }),
      ];
    case BlockKind.TABLE:
      return rtfTable(block, place);
    case BlockKind.RULE:
      return [paragraph('', place, String.raw`\brdrb\brdrs\brdrw10`)];
  }
}

export function rtfBlocks(
  blocks: readonly DocumentBlock[],
  rtl: boolean,
  isSpaced: boolean,
): string {
  const place = { rtl, indent: 0, marker: '', spaceAfter: isSpaced ? RTF_PARAGRAPH_GAP : 0 };
  return blocks.flatMap((block) => rtfBlock(block, place)).join('\n');
}
