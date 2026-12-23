import { RTF_HEADER } from '../constants/rtf.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { NicheBuild, RtfGroup, TextDocument } from '../types/niche.types';
import { rtfBlocks } from './rtf-blocks.utility';

/** Groups that hold no document text. */
const SKIPPED_GROUPS: ReadonlySet<string> = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'footnote',
]);

const SYMBOLS: ReadonlyMap<string, string> = new Map([
  ['par', '\n'],
  ['line', '\n'],
  ['sect', '\n'],
  ['page', '\n'],
  ['tab', '\t'],
  ['emdash', '—'],
  ['endash', '–'],
  ['lquote', '‘'],
  ['rquote', '’'],
  ['ldblquote', '“'],
  ['rdblquote', '”'],
  ['bullet', '•'],
]);

/** `\~`, `\_`, `\-` and a backslash before a line break; any other escaped sign is itself. */
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['~', ' '],
  ['_', '-'],
  ['-', ''],
  ['\r', '\n'],
]);

const CELL_ENDS: ReadonlySet<string> = new Set(['cell', 'nestcell']);
const ROW_ENDS: ReadonlySet<string> = new Set(['row', 'nestrow']);

export function buildRtf(document: TextDocument): NicheBuild {
  const body = rtfBlocks(document.blocks, document.rtl, document.isSpaced);
  const bytes = Buffer.from(`${RTF_HEADER}\n${body}\n}\n`, 'ascii');
  if (rtfToText(bytes) === '') {
    throw NicheError.verify('rtfText');
  }
  return { bytes };
}

/**
 * Text of an RTF file: one linear pass, no recursion. `\'hh` bytes are read as Windows-1252;
 * a file that declares another code page and uses them is refused rather than garbled.
 */
export function rtfToText(bytes: Buffer): string {
  const source = bytes.toString('latin1');
  if (!source.startsWith('{\\rtf')) {
    throw NicheError.corrupt(NicheReason.INVALID_FILE);
  }
  const codePage = /\\ansicpg(\d{1,6})/u.exec(source)?.[1] ?? '1252';
  const windows = new TextDecoder('windows-1252');
  const token =
    // eslint-disable-next-line security/detect-unsafe-regex -- one linear alternation; every repetition is bounded or a single class
    /\\([a-zA-Z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([\s\S])|([{}])|([^\\{}\r\n]+)/gu;
  const groups: RtfGroup[] = [{ skipped: false, fallbackChars: 1 }];
  let out = '';
  // `\uN` is followed by `\ucN` plain characters (one unless set) for readers without Unicode.
  let fallback = 0;
  // Cells ended and not yet written: a tab goes between two cells, never after the last one.
  let cells = 0;
  const add = (text: string): void => {
    if (text !== '') {
      out += '\t'.repeat(cells) + text;
      cells = 0;
    }
  };
  for (const [, word, number, hex, symbol, brace, text] of source.matchAll(token)) {
    const group = groups.at(-1);
    if (brace !== undefined || group === undefined) {
      fallback = 0;
      if (brace === '{') {
        groups.push({ ...(group ?? { skipped: true, fallbackChars: 1 }) });
      } else {
        groups.pop();
      }
    } else if (symbol === '*' || (word !== undefined && SKIPPED_GROUPS.has(word))) {
      group.skipped = true;
    } else if (word === 'uc') {
      group.fallbackChars = Math.max(0, Number(number ?? 1));
    } else if (group.skipped) {
      continue;
    } else if (word !== undefined) {
      fallback = word === 'u' ? group.fallbackChars : 0;
      if (ROW_ENDS.has(word)) {
        cells = Math.max(0, cells - 1);
        add('\n');
      } else if (CELL_ENDS.has(word)) {
        cells += 1;
      } else {
        add(
          word === 'u' ? String.fromCharCode(Number(number) & 0xffff) : (SYMBOLS.get(word) ?? ''),
        );
      }
    } else if (text !== undefined) {
      add(text.slice(fallback));
      fallback = Math.max(0, fallback - text.length);
    } else if (fallback > 0) {
      fallback -= 1;
    } else if (hex === undefined) {
      add(ESCAPES.get(symbol ?? '') ?? symbol ?? '');
    } else if (codePage === '1252') {
      add(windows.decode(Buffer.from(hex, 'hex')));
    } else {
      throw NicheError.corrupt(NicheReason.NOT_TEXT);
    }
  }
  return out.trim();
}
