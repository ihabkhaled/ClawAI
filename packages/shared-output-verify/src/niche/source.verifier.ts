import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import { decodeText } from '../utilities/text.utility';
import type { StructureVerifier } from '../verify.types';

type Cell = { cell_type?: unknown; source?: unknown };

const CELL_TYPES: readonly unknown[] = ['code', 'markdown', 'raw'];

function cellText({ cell_type: type, source }: Cell): string {
  const text = Array.isArray(source) ? source.join('') : source;
  assertIntact(CELL_TYPES.includes(type) && typeof text === 'string');
  return text;
}

/** nbformat 4 with real cells. */
export const verifyIpynb: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertType(text.trimStart().startsWith('{'));
  const book = JSON.parse(text) as { nbformat?: unknown; metadata?: unknown; cells?: unknown };
  assertIntact(book.nbformat === 4 && typeof book.metadata === 'object');
  assertIntact(Array.isArray(book.cells));
  return { text: book.cells.map((cell: Cell) => cellText(cell)).join('\n'), hasVisual: false };
};

/** A whole document: its groups and environments close, and its body holds something. */
export const verifyTex: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  // Comments may hold any brace.
  const source = text.replaceAll(/(?<!\\)%[^\n]*/gu, '');
  assertType(source.includes('\\documentclass'));
  let depth = 0;
  for (const [token] of source.matchAll(/\\[\s\S]|[{}]/gu)) {
    depth += Number(token === '{') - Number(token === '}');
    assertIntact(depth >= 0);
  }
  assertIntact(depth === 0);
  const open: string[] = [];
  for (const [, kind, name = ''] of source.matchAll(/\\(begin|end)\{([^{}]*)\}/gu)) {
    if (kind === 'begin') {
      open.push(name);
    } else {
      assertIntact(open.pop() === name);
    }
  }
  assertIntact(open.length === 0);
  const body = source.split('\\begin{document}').at(1)?.split('\\end{document}').at(0);
  assertIntact(body !== undefined);
  assertHolds(body.replaceAll(/\\maketitle|\s/gu, '') !== '');
  return { text, hasVisual: false };
};

/** RTF groups that hold no document text. */
const HIDDEN_GROUPS: ReadonlySet<string> = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  '*',
]);
// eslint-disable-next-line security/detect-unsafe-regex -- every alternative starts with its own sign
const RTF_TOKEN = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([\s\S])|([{}])|([^\\{}\r\n]+)/giu;
const BREAKS: ReadonlySet<string> = new Set(['par', 'line', 'tab', 'cell', 'row']);

/** Groups close exactly at the end of the file, and there is text outside the tables of fonts. */
export const verifyRtf: StructureVerifier = async (bytes) => {
  const source = bytes.toString('latin1').trimEnd();
  assertType(source.startsWith('{\\rtf1'));
  const hidden: boolean[] = [];
  const pieces: string[] = [];
  let read = 0;
  for (const match of source.matchAll(RTF_TOKEN)) {
    const [whole, word, number, hex, symbol, brace, text] = match;
    // Nothing follows the end of the first group.
    assertIntact(hidden.length > 0 || read === 0);
    read += whole.length;
    if (brace === '{') {
      hidden.push(hidden.at(-1) ?? false);
    } else if (brace === '}') {
      hidden.pop();
    } else if (HIDDEN_GROUPS.has(word ?? symbol ?? '')) {
      hidden.splice(-1, 1, true);
    } else if (hidden.at(-1) === false) {
      if (word === 'u') {
        pieces.push(String.fromCharCode(Number(number) & 0xff_ff));
      } else if (hex !== undefined) {
        pieces.push(String.fromCharCode(Number.parseInt(hex, 16)));
      } else {
        pieces.push(BREAKS.has(word ?? '') ? '\n' : (text ?? ''));
      }
    }
  }
  assertIntact(hidden.length === 0);
  return { text: pieces.join(''), hasVisual: source.includes('\\pict') };
};

const STL_HEADER = 84; // invariant(wire): the 80 free bytes and the triangle count of a binary STL
const STL_TRIANGLE = 50; // invariant(wire): one normal, three corners and two spare bytes

/** A binary STL of exactly the triangles it announces, with real corners that span a volume. */
export const verifyStl: StructureVerifier = async (bytes) => {
  assertType(bytes.length >= STL_HEADER);
  const count = bytes.readUInt32LE(STL_HEADER - 4);
  assertHolds(count > 0);
  assertIntact(bytes.length === STL_HEADER + count * STL_TRIANGLE);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let triangle = 0; triangle < count; triangle += 1) {
    const corners = STL_HEADER + triangle * STL_TRIANGLE + 12;
    for (let index = 0; index < 9; index += 1) {
      const value = bytes.readFloatLE(corners + index * 4);
      const axis = index % 3;
      assertIntact(Number.isFinite(value));
      low.splice(axis, 1, Math.min(low.at(axis) ?? value, value));
      high.splice(axis, 1, Math.max(high.at(axis) ?? value, value));
    }
  }
  assertHolds(low.every((value, axis) => (high.at(axis) ?? value) > value));
  return { text: '', hasVisual: true };
};
