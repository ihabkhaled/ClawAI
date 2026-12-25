/* eslint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import type { Element, Node } from '@xmldom/xmldom';

import { LimitUnit } from '../../../common/enums';
import {
  ODF,
  ODT_MIMETYPE,
  TABLE_CELLS,
  XHTML_BLOCKS,
  XHTML_LINES,
} from '../constants/niche.constants';
import { ODT_FONTS, ODT_STYLES } from '../constants/odt-styles.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type {
  NicheBuild,
  TextDocument,
  TextRule,
  ZipBounds,
  ZipReader,
} from '../types/niche.types';
import { odtBlocks } from './odt-blocks.utility';
import { childElements, elementsNamed, parseXml } from './xml.utility';
import { openZip, writeZip } from './zip.utility';

export async function buildOdt(document: TextDocument, bounds: ZipBounds): Promise<NicheBuild> {
  const body = odtBlocks(document.blocks, {
    rtl: document.rtl,
    paragraph: document.isSpaced ? 'Text' : 'Line',
    inList: false,
  });
  const names = ['office', 'text', 'style', 'table'].map(
    (name) => `xmlns:${name}="${ODF}${name}:1.0"`,
  );
  const content =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<office:document-content ${names.join(' ')} xmlns:fo="${ODF}xsl-fo-compatible:1.0" ` +
    `xmlns:svg="${ODF}svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.2">` +
    `${ODT_FONTS}<office:automatic-styles>${ODT_STYLES}</office:automatic-styles>` +
    `<office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const manifest =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<manifest:manifest xmlns:manifest="${ODF}manifest:1.0" manifest:version="1.2">` +
    `<manifest:file-entry manifest:full-path="/" manifest:media-type="${ODT_MIMETYPE}"/>` +
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>' +
    '</manifest:manifest>';
  const bytes = await writeZip([
    { path: 'mimetype', content: ODT_MIMETYPE, store: true },
    { path: 'content.xml', content },
    { path: 'META-INF/manifest.xml', content: manifest },
  ]);
  if ((await readOdt(await openZip(bytes, bounds), bounds)).trim() === '') {
    throw NicheError.verify('odtText');
  }
  return { bytes };
}

/** Text built from tags ("1000 spaces") can outgrow the file, so it has the same limit. */
function assertTextLength(length: number, limit: number): void {
  if (length > limit) {
    throw NicheError.limit(limit, length, LimitUnit.CHARACTERS);
  }
}

/** Whether the text stands in `<pre>`, where the source's own spaces and lines are shown. */
function isPreformatted(node: Node): boolean {
  let parent = node.parentNode;
  // `<pre><code><span>` is as deep as a coloured listing goes.
  for (let depth = 0; depth < 3 && parent !== null; depth += 1) {
    if ((parent as Element).localName === 'pre') {
      return true;
    }
    parent = parent.parentNode;
  }
  return false;
}

/** XHTML text as a page shows it: a run of spaces and line breaks is one space, none at a line start. */
function sourceText(node: Node, atLineStart: boolean): string {
  const value = node.nodeValue ?? '';
  if (isPreformatted(node)) {
    return value;
  }
  const text = value.replaceAll(/[ \t\r\n]+/gu, ' ');
  return atLineStart ? text.trimStart() : text;
}

function isLastElement(element: Element): boolean {
  let next = element.nextSibling;
  while (next !== null && next.nodeType !== 1) {
    next = next.nextSibling;
  }
  return next === null;
}

/** What follows a part of a table: a tab after a cell, a line break after a row; null elsewhere. */
function tableBreak(element: Element): string | null {
  const name = element.localName ?? '';
  if (TABLE_CELLS.has(name)) {
    return isLastElement(element) ? '' : '\t';
  }
  if (name === 'table-row' || name === 'tr') {
    return '\n';
  }
  const holder = (element.parentNode as Element | null)?.localName ?? '';
  return name === 'p' && TABLE_CELLS.has(holder) ? (isLastElement(element) ? '' : ' ') : null;
}

/** Depth-first text of a tree with an explicit stack, so deep nesting cannot overflow. */
function walk(root: Element, rule: TextRule, maxChars: number): string {
  let out = '';
  // Kept apart: looking at the end of `out` would copy the whole text every time.
  let last = '\n';
  const add = (text: string): void => {
    out += text;
    last = text.at(-1) ?? last;
  };
  const stack: (Node | string)[] = [root];
  while (stack.length > 0) {
    assertTextLength(out.length, maxChars);
    const node = stack.pop();
    if (typeof node === 'string') {
      add(node);
    } else if (node?.nodeType === 3 || node?.nodeType === 4) {
      add(rule.collapses === true ? sourceText(node, /\s/u.test(last)) : (node.nodeValue ?? ''));
    } else if (node?.nodeType === 1) {
      const element = node as Element;
      add(rule.before?.(element) ?? '');
      stack.push(rule.after(element));
      for (let index = element.childNodes.length - 1; index >= 0; index -= 1) {
        // eslint-disable-next-line security/detect-object-injection -- numeric index
        const child = element.childNodes[index];
        if (child) {
          stack.push(child);
        }
      }
    }
  }
  return out;
}

function odtBefore(element: Element): string {
  if (element.localName === 's') {
    return ' '.repeat(Math.min(Number(element.getAttribute('text:c') ?? 1) || 1, 1000));
  }
  if (element.localName === 'tab') {
    return '\t';
  }
  return element.localName === 'line-break' ? '\n' : '';
}

async function readOdt(zip: ZipReader, bounds: ZipBounds): Promise<string> {
  const root = parseXml(await zip.text('content.xml'));
  // A document has one body; walking a body inside a body would repeat its text.
  const body = elementsNamed(root, 'body')[0];
  const rule: TextRule = {
    before: odtBefore,
    after: (element) =>
      tableBreak(element) ?? (element.localName === 'p' || element.localName === 'h' ? '\n' : ''),
  };
  return body === undefined ? '' : walk(body, rule, bounds.maxUnpackedBytes);
}

/**
 * One pass, each text run read once. A paragraph inside a paragraph (a text box) is its own line
 * after the one that holds it, so nesting never repeats or joins text.
 */
async function readDocx(zip: ZipReader): Promise<string> {
  const lines: string[][] = [];
  const open: string[][] = [];
  const chosen = new Set<Node | null>();
  // `null` closes the paragraph opened last.
  const stack: (Node | null)[] = [parseXml(await zip.text('word/document.xml'))];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === null) {
      open.pop();
    } else if (node?.nodeType === 3 || node?.nodeType === 4) {
      if ((node.parentNode as Element | null)?.localName === 't') {
        open.at(-1)?.push(node.nodeValue ?? '');
      }
    } else if (node?.nodeType === 1) {
      const name = (node as Element).localName;
      // Layout properties hold tab stops, not text; a fallback repeats the choice before it.
      if (
        name === 'pPr' ||
        name === 'rPr' ||
        (name === 'Fallback' && chosen.has(node.parentNode))
      ) {
        continue;
      }
      if (name === 'p') {
        const line: string[] = [];
        lines.push(line);
        open.push(line);
        stack.push(null);
      } else if (name === 'tab' || name === 'br' || name === 'cr') {
        open.at(-1)?.push(name === 'tab' ? '\t' : '\n');
      } else if (name === 'Choice') {
        chosen.add(node.parentNode);
      }
      for (let child = node.lastChild; child !== null; child = child.previousSibling) {
        stack.push(child);
      }
    }
  }
  return lines.map((line) => line.join('')).join('\n');
}

function xhtmlBreak(name: string): string {
  if (!XHTML_BLOCKS.has(name)) {
    return '';
  }
  return XHTML_LINES.has(name) ? '\n' : '\n\n';
}

/** Chapters in spine order; a chapter that is missing or encrypted fails the whole read. */
async function readEpub(zip: ZipReader, bounds: ZipBounds): Promise<string> {
  if (zip.has('META-INF/encryption.xml')) {
    throw NicheError.corrupt(NicheReason.PROTECTED);
  }
  const container = parseXml(await zip.text('META-INF/container.xml'));
  const opfPath = elementsNamed(container, 'rootfile')[0]?.getAttribute('full-path') ?? '';
  const opf = parseXml(await zip.text(opfPath));
  const base = opfPath.slice(0, opfPath.lastIndexOf('/') + 1);
  const items = new Map(
    elementsNamed(opf, 'item').map((item) => [item.getAttribute('id'), item.getAttribute('href')]),
  );
  const chapters: string[] = [];
  for (const reference of elementsNamed(opf, 'spine').flatMap((spine) => childElements(spine))) {
    const href = items.get(reference.getAttribute('idref')) ?? '';
    const source = await zip.text(`${base}${href.split('#')[0] ?? ''}`);
    const body = elementsNamed(parseXml(source.replaceAll('&nbsp;', '&#160;')), 'body')[0];
    if (body !== undefined) {
      const rule: TextRule = {
        after: (element) => tableBreak(element) ?? xhtmlBreak(element.localName ?? ''),
        collapses: true,
      };
      const lines = walk(body, rule, bounds.maxUnpackedBytes).split('\n');
      const text = lines.map((line) => line.trimEnd()).join('\n');
      chapters.push(text.replaceAll(/\n{3,}/gu, '\n\n').trim());
    }
  }
  return chapters.join('\n\n');
}

export async function zipDocumentText(
  bytes: Buffer,
  format: 'docx' | 'odt' | 'epub',
  bounds: ZipBounds,
): Promise<string> {
  const zip = await openZip(bytes, bounds);
  const readers = { docx: readDocx, odt: readOdt, epub: readEpub };
  // eslint-disable-next-line security/detect-object-injection -- format is a typed union
  return readers[format](zip, bounds);
}
