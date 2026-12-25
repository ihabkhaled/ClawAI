/* oxlint-disable unicorn/prefer-spread -- xmldom lists are array-likes, not iterables */
/* oxlint-disable security/detect-object-injection -- the engine's own stack position */
import { crc32 } from 'node:zlib';

import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { DOMParser, type Element, type Node } from '@xmldom/xmldom';
import { type Entry, fromBufferPromise, type ZipFile } from 'yauzl';

import {
  DTD_PATTERN,
  ENCRYPTED_OFFICE_MAGIC,
  MAX_XML_DEPTH,
  ZIP_ENCRYPTED_BIT,
} from './compare.constants';
import { CompareReason } from './compare.enum';
import { assertWithin, CompareError, corrupt } from './compare.error';
import type { PackageBounds, TextLine, XmlTextCollector } from './compare.types';

/** yauzl checks the length only: the CRC is what shows that the content was changed. */
async function entryText(zip: ZipFile, entry: Entry): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    chunks.push(chunk as Buffer);
  }
  const bytes = Buffer.concat(chunks);
  if (crc32(bytes) !== entry.crc32) {
    throw corrupt(CompareReason.UNREADABLE);
  }
  return bytes.toString('utf8');
}

/** Only the wanted XML parts are unpacked, within the bounds; nothing in them is followed or run. */
export async function readParts(
  bytes: Buffer,
  wanted: RegExp,
  bounds: PackageBounds,
): Promise<Map<string, string>> {
  if (bytes.subarray(0, ENCRYPTED_OFFICE_MAGIC.length).equals(ENCRYPTED_OFFICE_MAGIC)) {
    throw new CompareError(FileErrorCode.PASSWORD_REQUIRED);
  }
  const parts = new Map<string, string>();
  try {
    const zip = await fromBufferPromise(bytes, { lazyEntries: true });
    assertWithin('entries', zip.entryCount, bounds.maxEntries);
    let total = 0;
    for await (const entry of zip.eachEntry()) {
      if ((entry.generalPurposeBitFlag & ZIP_ENCRYPTED_BIT) !== 0) {
        throw new CompareError(FileErrorCode.PASSWORD_REQUIRED);
      }
      if (!wanted.test(entry.fileName)) {
        continue;
      }
      // The declared size is checked first, and yauzl fails a stream that does not match it.
      total += entry.uncompressedSize;
      assertWithin('textBytes', total, bounds.maxTextBytes);
      parts.set(entry.fileName, await entryText(zip, entry));
    }
  } catch (error) {
    throw error instanceof CompareError ? error : corrupt(CompareReason.UNREADABLE);
  }
  return parts;
}

export function parseXml(source: string): Element {
  const fail = (): never => {
    throw corrupt(CompareReason.UNREADABLE);
  };
  if (source.includes('\u0000') || DTD_PATTERN.test(source)) {
    return fail();
  }
  const parser = new DOMParser({
    onError: (level) => {
      if (level !== 'warning') {
        fail();
      }
    },
  });
  let root: Element | null;
  try {
    root = parser.parseFromString(source, 'application/xml').documentElement;
  } catch {
    return fail();
  }
  return root ?? fail();
}

/** The character a layout element stands for, if it is one. */
function inline(element: Element, odf: boolean): string | null {
  const name = element.localName;
  // In DOCX a `tab` outside a run is a tab stop setting, not a character.
  if (name === 'tab' && (odf || element.parentNode?.nodeName.endsWith(':r') === true)) {
    return '\t';
  }
  if (name === 'br' || name === 'line-break') {
    return '\n';
  }
  return odf && name === 's' ? ' ' : null;
}

function write(collector: XmlTextCollector, text: string): void {
  const last = collector.open.length - 1;
  if (last >= 0) {
    collector.open[last] += text;
  }
}

function walk(node: Node, collector: XmlTextCollector, inText: boolean, depth: number): void {
  if (depth > MAX_XML_DEPTH) {
    throw corrupt(CompareReason.UNREADABLE);
  }
  if (node.nodeType === node.TEXT_NODE) {
    write(collector, inText ? (node.nodeValue ?? '') : '');
    return;
  }
  // A Fallback repeats the text of the Choice beside it.
  if (node.nodeType !== node.ELEMENT_NODE || (node as Element).localName === 'Fallback') {
    return;
  }
  const element = node as Element;
  write(collector, inline(element, collector.odf) ?? '');
  const isParagraph = element.localName === 'p' || element.localName === 'h';
  if (isParagraph) {
    collector.open.push('');
  }
  const reads = collector.odf ? isParagraph || inText : element.localName === 't';
  for (const item of Array.from(element.childNodes)) {
    walk(item, collector, reads, depth + 1);
  }
  if (isParagraph) {
    collector.lines.push(...(collector.open.pop() ?? '').split('\n'));
  }
}

function paragraphs(root: Element, odf: boolean): string[] {
  const collector: XmlTextCollector = { lines: [], open: [], odf };
  walk(root, collector, false, 0);
  return collector.lines;
}

function attribute(element: Element, localName: string, prefixed: boolean): string {
  const found = Array.from(element.attributes).find(
    (item) => item.localName === localName && item.name.includes(':') === prefixed,
  );
  return found?.value ?? '';
}

/** Slides in the order the deck shows them, which is not the order of their file names. */
function slideNames(parts: ReadonlyMap<string, string>): string[] {
  const deck = parts.get('ppt/presentation.xml');
  const links = parts.get('ppt/_rels/presentation.xml.rels');
  if (deck === undefined || links === undefined) {
    throw corrupt(CompareReason.UNREADABLE);
  }
  const targets = new Map(
    Array.from(parseXml(links).getElementsByTagNameNS('*', 'Relationship')).map((link) => [
      attribute(link, 'Id', false),
      `ppt/${attribute(link, 'Target', false).replace(/^\/?(ppt\/)?/, '')}`,
    ]),
  );
  return Array.from(parseXml(deck).getElementsByTagNameNS('*', 'sldId')).map(
    (slide) => targets.get(attribute(slide, 'id', true)) ?? '',
  );
}

function numbered(texts: readonly string[], page?: number): TextLine[] {
  return texts.map((text, index) => ({
    text,
    line: index + 1,
    ...(page !== undefined && { page }),
  }));
}

/** The visible text of a DOCX, ODT, ODP or PPTX body. Headers, footers and notes are not read. */
export async function readOfficeLines(
  bytes: Buffer,
  format: FileFormat,
  bounds: PackageBounds,
): Promise<TextLine[]> {
  if (format === FileFormat.PPTX) {
    const wanted = /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/[^/]+\.xml)$/;
    const parts = await readParts(bytes, wanted, bounds);
    return slideNames(parts).flatMap((name, index) => {
      const slide = parts.get(name);
      if (slide === undefined) {
        throw corrupt(CompareReason.UNREADABLE);
      }
      return numbered(paragraphs(parseXml(slide), false), index + 1);
    });
  }
  const odf = format !== FileFormat.DOCX;
  const main = odf ? 'content.xml' : 'word/document.xml';
  const parts = await readParts(bytes, odf ? /^content\.xml$/ : /^word\/document\.xml$/, bounds);
  const source = parts.get(main);
  if (source === undefined) {
    throw corrupt(CompareReason.UNREADABLE);
  }
  return numbered(paragraphs(parseXml(source), odf));
}
