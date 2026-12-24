import { decodeEntities } from '../utilities/text.utility';
import { yieldTurn } from '../utilities/turn.utility';
import { type Parts, xmlParts } from '../utilities/xml.utility';
import { readZip } from '../utilities/zip-reader.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { StructureContext, StructureVerifier } from '../verify.types';

async function openPackage(
  bytes: Buffer,
  { limits, signal }: StructureContext,
  mainPart: string,
  mainType: string,
): Promise<{ parts: Parts; main: string }> {
  const parts = await xmlParts(await readZip(bytes, limits, signal), limits, signal);
  if (parts.get('[Content_Types].xml')?.includes(mainType) !== true) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  const main = parts.get(mainPart);
  if (main === undefined || !parts.has('_rels/.rels')) {
    throw failed(VerifyCheck.CORRUPT);
  }
  return { parts, main };
}

// The text elements of each format: Word, DrawingML, sheet string and sheet value.
const WORD_TEXT = /<w:t\b[^<>]*>([^<]*)<\/w:t>/gu;
const DRAWING_TEXT = /<a:t\b[^<>]*>([^<]*)<\/a:t>/gu;
const SHEET_TEXT = /<t\b[^<>]*>([^<]*)<\/t>/gu;
const SHEET_VALUE = /<v\b[^<>]*>([^<]*)<\/v>/gu;

const BLOCKS_PER_TURN = 2_000; // invariant(math): paragraphs or rows read in one event-loop turn

/** The text of the matched elements, one line per block. */
function linesOf(blocks: readonly string[], pattern: RegExp): string[] {
  return blocks
    .map((block) =>
      decodeEntities(Array.from(block.matchAll(pattern), (match) => match[1]).join('')),
    )
    .filter((line) => line.trim().length > 0);
}

/** The part cut at every end tag of `block`, a bounded number of blocks per event-loop turn. */
async function* blocksOf(
  xml: string,
  block: string,
  signal: AbortSignal,
): AsyncGenerator<string[]> {
  const blocks = xml.split(`</${block}>`);
  for (let from = 0; from < blocks.length; from += BLOCKS_PER_TURN) {
    await yieldTurn(signal);
    yield blocks.slice(from, from + BLOCKS_PER_TURN);
  }
}

async function textOf(
  xml: string,
  pattern: RegExp,
  block: string,
  signal: AbortSignal,
): Promise<string> {
  const lines: string[] = [];
  for await (const blocks of blocksOf(xml, block, signal)) {
    lines.push(linesOf(blocks, pattern).join('\n'));
  }
  return lines.filter((line) => line.length > 0).join('\n');
}

function numbered(parts: Parts, pattern: RegExp): string[] {
  return [...parts.keys()]
    .filter((name) => pattern.test(name))
    .toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => parts.get(name) ?? '');
}

export const verifyDocx: StructureVerifier = async (bytes, context) => {
  const { main } = await openPackage(
    bytes,
    context,
    'word/document.xml',
    'wordprocessingml.document.main+xml',
  );
  return {
    text: await textOf(main, WORD_TEXT, 'w:p', context.signal),
    hasVisual: /<w:(?:drawing|object|pict)[\s/>]/u.test(main),
  };
};

export const verifyXlsx: StructureVerifier = async (bytes, context) => {
  const { parts } = await openPackage(
    bytes,
    context,
    'xl/workbook.xml',
    'spreadsheetml.sheet.main+xml',
  );
  const sheets = numbered(parts, /^xl\/worksheets\/[^/]+\.xml$/u);
  if (sheets.length === 0) {
    throw failed(VerifyCheck.CORRUPT);
  }
  let rows = 0;
  let columns = 0;
  const strings = parts.get('xl/sharedStrings.xml') ?? '';
  const values: string[] = [await textOf(strings, SHEET_TEXT, 'si', context.signal)];
  for (const sheet of sheets) {
    for await (const sheetRows of blocksOf(sheet, 'row', context.signal)) {
      for (const row of sheetRows) {
        const count = row.match(/<(?:v|is)>/gu)?.length ?? 0;
        if (count === 0) {
          continue;
        }
        rows += 1;
        columns = Math.max(columns, count);
        const cells = row.split('</c>');
        values.push(...linesOf(cells, SHEET_TEXT), ...linesOf(cells, SHEET_VALUE));
      }
    }
  }
  return {
    text: values.filter((value) => value.length > 0).join('\n'),
    hasVisual: [...parts.keys()].some((name) => name.startsWith('xl/charts/')),
    rows,
    columns,
    sheets: sheets.length,
  };
};

export const verifyPptx: StructureVerifier = async (bytes, context) => {
  const { parts } = await openPackage(
    bytes,
    context,
    'ppt/presentation.xml',
    'presentationml.presentation.main+xml',
  );
  const slides = numbered(parts, /^ppt\/slides\/[^/]+\.xml$/u);
  if (slides.length === 0) {
    throw failed(VerifyCheck.EMPTY);
  }
  const texts: string[] = [];
  for (const slide of slides) {
    texts.push(await textOf(slide, DRAWING_TEXT, 'a:p', context.signal));
  }
  return {
    text: texts.filter((text) => text.length > 0).join('\n'),
    hasVisual: slides.some((slide) => /<p:(?:pic|graphicFrame)[\s/>]/u.test(slide)),
    slides: slides.length,
  };
};
