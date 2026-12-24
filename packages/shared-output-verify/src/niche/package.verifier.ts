import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import { decodeEntities, visibleHtmlText } from '../utilities/text.utility';
import { type Parts, xmlElements, xmlParts } from '../utilities/xml.utility';
import { readZip } from '../utilities/zip-reader.utility';
import type { OutputFacts, StructureContext, StructureVerifier } from '../verify.types';

const LOCAL_HEADER = 30; // invariant(wire): the fixed part of a ZIP entry header
const MARK = 'mimetype';

/** The parts of an OpenDocument file or book, whose first entry names its type in plain bytes. */
async function openMarked(
  bytes: Buffer,
  { limits, signal }: StructureContext,
  mimeType: string,
  extensions: readonly string[],
): Promise<{ parts: Parts; names: ReadonlySet<string> }> {
  const entries = await readZip(bytes, limits, signal);
  const mark = `${MARK}${mimeType}`;
  assertType(bytes.toString('latin1', LOCAL_HEADER, LOCAL_HEADER + mark.length) === mark);
  assertType(entries[0]?.name === MARK && entries[0].data.toString('latin1') === mimeType);
  const parts = await xmlParts(entries, limits, signal, extensions);
  return { parts, names: new Set(entries.map(({ name }) => name)) };
}

const ODF = 'application/vnd.oasis.opendocument';

async function openDocument(
  bytes: Buffer,
  context: StructureContext,
  kind: string,
): Promise<string> {
  const { parts } = await openMarked(bytes, context, `${ODF}.${kind}`, ['.xml']);
  const content = parts.get('content.xml');
  assertIntact(parts.has('META-INF/manifest.xml') && content !== undefined);
  assertType(content.includes(`<office:${kind}`));
  return content;
}

/** The text between tags, one line per paragraph, heading or cell. */
function odfText(xml: string): string {
  const spaced = xml.replaceAll(/<text:(?:s|tab|line-break)\b[^<>]*\/>/gu, ' ');
  const lines = spaced.replaceAll(/<\/(?:text:p|text:h)>/gu, '\n');
  const between = Array.from(lines.matchAll(/<[^<>]*>|([^<]+|<)/gu), ([, text = '']) => text);
  return decodeEntities(between.join('')).trim();
}

export const verifyOdt: StructureVerifier = async (bytes, context) => {
  const content = await openDocument(bytes, context, 'text');
  const body = content.slice(content.indexOf('<office:text'));
  return { text: odfText(body), hasVisual: /<draw:(?:image|frame)[\s/>]/u.test(body) };
};

export const verifyOds: StructureVerifier = async (bytes, context) => {
  const content = await openDocument(bytes, context, 'spreadsheet');
  const tables = content.split('<table:table ').slice(1);
  const rows = tables.flatMap((table) =>
    table.split('</table:table-row>').filter((row) => /office:value|<text:p>/u.test(row)),
  );
  assertHolds(tables.length > 0);
  const widths = rows.map((row) => row.match(/<table:table-cell[\s/>]/gu)?.length ?? 0);
  return {
    text: odfText(content.slice(content.indexOf('<office:spreadsheet'))),
    hasVisual: false,
    rows: rows.length,
    columns: widths.reduce((most, width) => Math.max(most, width), 0),
    sheets: tables.length,
  };
};

/** A path of the book, relative to the folder of its package document. */
function resolvePart(packagePath: string, href: string): string {
  const base = new URL(packagePath, 'epub:///');
  return decodeURIComponent(new URL(href, base).pathname).replace(/^\//u, '');
}

/** The book opens at its package document, every listed part is there, and every chapter reads. */
export const verifyEpub: StructureVerifier = async (bytes, context): Promise<OutputFacts> => {
  const { parts, names } = await openMarked(bytes, context, 'application/epub+zip', [
    '.xml',
    '.opf',
    '.xhtml',
    '.ncx',
  ]);
  const container = parts.get('META-INF/container.xml');
  assertIntact(container !== undefined);
  const root = xmlElements(container).find(({ name }) => name === 'rootfile');
  const packagePath = root?.attributes.get('full-path') ?? '';
  const book = parts.get(packagePath);
  assertIntact(book !== undefined);
  const elements = xmlElements(book);
  const items = elements.filter(({ name }) => name === 'item');
  const files = new Map(
    items.map(({ attributes }) => [
      attributes.get('id'),
      resolvePart(packagePath, attributes.get('href') ?? ''),
    ]),
  );
  assertIntact([...files.values()].every((file) => names.has(file)));
  assertIntact(items.some(({ attributes }) => attributes.get('properties')?.includes('nav')));
  const chapters = elements
    .filter(({ name }) => name === 'itemref')
    .map(({ attributes }) => parts.get(files.get(attributes.get('idref')) ?? ''));
  assertHolds(chapters.length > 0);
  assertIntact(chapters.every((chapter) => chapter !== undefined));
  const pages = chapters.filter((chapter) => chapter !== undefined);
  return {
    text: pages.map((page) => visibleHtmlText(page)).join('\n'),
    hasVisual: pages.some((page) => /<(?:img|svg|image)[\s/>]/u.test(page)),
  };
};
