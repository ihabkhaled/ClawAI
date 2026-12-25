import { FileErrorCode, FileFormat } from '@claw/shared-types';
import type { Document } from '@xmldom/xmldom';

import { DOCX_TEXT_PART_PATTERN } from '../office-edit/constants/office-edit.constants';
import type { OfficePackage, PackageBounds } from '../office-edit/types/office-edit.types';
import { withUsualMainPart } from '../office-edit/utilities/main-part.utility';
import {
  assertEditable,
  readPackage,
  writePackage,
} from '../office-edit/utilities/package.utility';
import { paragraphText, replaceInPart } from '../office-edit/utilities/text.utility';
import { verifyPackage } from '../office-edit/utilities/verify.utility';
import {
  children,
  dropIds,
  elements,
  parseXml,
  rootOf,
  writePart,
} from '../office-edit/utilities/xml.utility';
import {
  DOCUMENT_PART,
  DRAWING_ID,
  PAGE_BREAK,
  PARAGRAPHS,
  PER_COPY_UNIQUE,
  PLACEHOLDER_PATTERN,
  SETTINGS_PART,
  SETTINGS_RELS_PART,
  TOKEN_CHARS,
  TOKEN_PATTERN,
} from './mail-merge.constants';
import { MailMergeReason } from './mail-merge.enum';
import { MailMergeError } from './mail-merge.error';
import type { MergeTemplate, TokenFor } from './mail-merge.types';
import { flattenMergeFields } from './merge-fields.utility';
import { copiesWithin, escapeMarkup } from './text-template.utility';

/** A mail-merge template keeps a link to its data source: that outside reference is removed. */
function dropDataSource(pack: OfficePackage): void {
  if (pack.has(SETTINGS_PART)) {
    const document = parseXml(pack.get(SETTINGS_PART) ?? Buffer.alloc(0));
    for (const node of elements(document, 'mailMerge')) {
      node.parentNode?.removeChild(node);
    }
    writePart(pack, SETTINGS_PART, document);
  }
  if (pack.has(SETTINGS_RELS_PART)) {
    const document = parseXml(pack.get(SETTINGS_RELS_PART) ?? Buffer.alloc(0));
    for (const node of elements(document, 'Relationship')) {
      if (/\/(?:mailMergeSource|mailMergeHeaderSource)$/u.test(node.getAttribute('Type') ?? '')) {
        node.parentNode?.removeChild(node);
      }
    }
    writePart(pack, SETTINGS_RELS_PART, document);
  }
}

function hasOpenBraces(document: Document): boolean {
  return elements(document, 'p').some((item) => paragraphText(item, PARAGRAPHS).includes('{{'));
}

/** Once per part: every placeholder becomes a token, even when it is split across runs. */
function tokenisePart(pack: OfficePackage, name: string, tokenFor: TokenFor): void {
  const document = parseXml(pack.get(name) ?? Buffer.alloc(0));
  flattenMergeFields(document);
  for (const text of elements(document, 't')) {
    const shown = text.textContent ?? '';
    if (shown.search(TOKEN_CHARS) !== -1) {
      text.textContent = shown.replaceAll(TOKEN_CHARS, '');
    }
  }
  const found = elements(document, 'p').flatMap((paragraph) => [
    ...paragraphText(paragraph, PARAGRAPHS).matchAll(PLACEHOLDER_PATTERN),
  ]);
  // Asked for every one of them, so that each counts towards the limit; replaced once per name.
  const markers = new Map(
    found.map(([whole, brace, mark]) => [
      whole,
      tokenFor(brace ?? mark ?? '', brace !== undefined),
    ]),
  );
  for (const [whole, marker] of markers) {
    if (marker !== null) {
      const literal = whole.replaceAll(/[$()*+.?[\\\]^{|}]/gu, '\\$&');
      // The placeholder is escaped above: a literal search, so it cannot backtrack.
      // oxlint-disable-next-line security/detect-non-literal-regexp
      replaceInPart(document, PARAGRAPHS, new RegExp(literal, 'gu'), marker);
    }
  }
  if (hasOpenBraces(document)) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.BROKEN_PLACEHOLDER);
  }
  for (const text of elements(document, 't')) {
    if ((text.textContent ?? '').search(TOKEN_PATTERN) !== -1) {
      text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    }
  }
  writePart(pack, name, document);
}

/** A line break or tab in a cell stays one, inside the same run. */
function wordText(value: string): string {
  return escapeMarkup(value)
    .replaceAll('\n', '</w:t><w:br/><w:t xml:space="preserve">')
    .replaceAll('\t', '</w:t><w:tab/><w:t xml:space="preserve">');
}

function fillXml(xml: string, values: readonly string[]): string {
  return xml.replaceAll(TOKEN_PATTERN, (_, index: string) => wordText(values[Number(index)] ?? ''));
}

/** The body cut into what every copy repeats and the final section settings, which appear once. */
function splitBody(pack: OfficePackage): { head: string; body: string; tail: string } {
  const document = parseXml(pack.get(DOCUMENT_PART) ?? Buffer.alloc(0));
  for (const name of PER_COPY_UNIQUE) {
    for (const node of elements(document, name)) {
      node.parentNode?.removeChild(node);
    }
  }
  const [body] = elements(document, 'body');
  dropIds(rootOf(document));
  const clean: OfficePackage = new Map();
  writePart(clean, DOCUMENT_PART, document);
  const xml = clean.get(DOCUMENT_PART)?.toString('utf8') ?? '';
  const open = /<w:body\b[^<>]*>/u.exec(xml);
  if (open === null || body === undefined) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.BAD_TEMPLATE);
  }
  const start = open.index + open[0].length;
  const hasSection = children(body, 'sectPr').length > 0;
  const end = hasSection ? xml.lastIndexOf('<w:sectPr') : xml.lastIndexOf('</w:body>');
  return { head: xml.slice(0, start), body: xml.slice(start, end), tail: xml.slice(end) };
}

export async function docxTemplate(
  bytes: Buffer,
  bounds: PackageBounds,
  tokenFor: TokenFor,
): Promise<MergeTemplate> {
  const original = withUsualMainPart(await readPackage(bytes, bounds), FileFormat.DOCX);
  const pack: OfficePackage = new Map(original);
  dropDataSource(pack);
  assertEditable(pack, FileFormat.DOCX);
  const textParts = [...pack.keys()].filter((name) => DOCX_TEXT_PART_PATTERN.test(name));
  for (const name of textParts) {
    tokenisePart(pack, name, tokenFor);
  }
  const texts = new Map(textParts.map((name) => [name, pack.get(name)?.toString('utf8') ?? '']));

  const build = async (parts: ReadonlyMap<string, string>): Promise<Buffer> => {
    const filled: OfficePackage = new Map(pack);
    for (const [name, xml] of parts) {
      filled.set(name, Buffer.from(xml, 'utf8'));
    }
    const output = await writePackage(filled);
    await verifyPackage(output, filled, original, FileFormat.DOCX, bounds);
    return output;
  };
  const fillAll = (values: readonly string[]): Map<string, string> =>
    new Map([...texts].map(([name, xml]) => [name, fillXml(xml, values)]));

  return {
    render: (values) => build(fillAll(values)),
    combine: (rows) => {
      // Headers, footers and notes exist once, so they cannot differ between rows.
      const shared = [...texts].filter(([name]) => name !== DOCUMENT_PART);
      if (shared.some(([, xml]) => xml.search(TOKEN_PATTERN) !== -1)) {
        throw new MailMergeError(
          FileErrorCode.UNSUPPORTED_SOURCE,
          MailMergeReason.COMBINED_HEADER_FIELD,
        );
      }
      const { head, body, tail } = splitBody(pack);
      let drawing = 0;
      const nextId = (_: string, open: string, close: string): string => {
        drawing += 1;
        return `${open}${String(drawing)}${close}`;
      };
      // The parts are compressed on the way out, so the unpacked limit is the one that applies.
      const copies = copiesWithin(
        rows,
        (values) => fillXml(body, values).replaceAll(DRAWING_ID, nextId),
        bounds.maxInflatedBytes,
      );
      const document = `${head}${copies.join(PAGE_BREAK)}${tail}`;
      return build(new Map([...fillAll([]), [DOCUMENT_PART, document]]));
    },
  };
}
