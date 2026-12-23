import { posix } from 'node:path';

import { FileFormat } from '@claw/shared-types';

import {
  CENTRED_TITLES,
  CHART_PARTS,
  DRAWING_DIALECT,
  FORMULA_TAG,
  HEADER_NAME_ELEMENTS,
  HEADER_NAME_PARTS,
  MEDIA_PARTS,
  RELATIONSHIPS_PART,
  ROOT_RELATIONSHIPS,
  SHEET_DIALECT,
  SHEET_DRAWING_PARTS,
  SHEET_PARTS,
  SLIDE_MASTER,
  SLIDE_PARTS,
  TEXT_RELATIONSHIPS,
  WORD_DIALECT,
  WORD_MAIN_PART,
  WORD_PARTS,
  WORKSHEET_PARTS,
} from '../constants/document-translation.constants';
import { TranslationNote, XmlTokenKind } from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import type {
  DocumentTurn,
  DrawingFrame,
  OoxmlBounds,
  OpenedDocument,
  PackageReader,
  ScannedParagraph,
  ScannedPart,
  XmlBudget,
  XmlDialect,
  XmlEdit,
} from '../types/document-translation.types';
import {
  complexMarks,
  drawingDirection,
  drawingFrames,
  isMostlyRtl,
  readsRtl,
  tableDirection,
  wordAlignment,
  wordDirection,
} from './direction.utility';
import { groupText, scanParagraphs } from './paragraph-scan.utility';
import {
  applyEdits,
  escapeXmlText,
  readAttribute,
  tokenizeXml,
  withAttribute,
} from './xml.utility';
import { openPackage } from './zip-package.utility';

function dialectByName(format: FileFormat, name: string): XmlDialect | null {
  if (format === FileFormat.DOCX) {
    return WORD_PARTS.test(name) ? WORD_DIALECT : null;
  }
  if (format === FileFormat.PPTX) {
    return SLIDE_PARTS.test(name) ? DRAWING_DIALECT : null;
  }
  if (SHEET_DRAWING_PARTS.test(name)) {
    return DRAWING_DIALECT;
  }
  return SHEET_PARTS.test(name) ? SHEET_DIALECT : null;
}

function rootFolder(format: FileFormat): string {
  if (format === FileFormat.DOCX) {
    return 'word/';
  }
  return format === FileFormat.PPTX ? 'ppt/' : 'xl/';
}

/**
 * The parts that hold text, found through the package's relationships, because an editor may name
 * the body `word/document2.xml`. A DOCX whose body is not there is refused, never half translated.
 */
async function linkedParts(
  format: FileFormat,
  reader: PackageReader,
  budget: XmlBudget,
): Promise<ReadonlyMap<string, XmlDialect>> {
  const known = TEXT_RELATIONSHIPS.get(format);
  const parts = new Map<string, XmlDialect>();
  let main = WORD_MAIN_PART;
  for (const source of reader.paths.filter((item) => RELATIONSHIPS_PART.test(item))) {
    const folder = RELATIONSHIPS_PART.exec(source)?.[1] ?? '';
    const xml = await reader.text(source);
    for (const token of tokenizeXml(xml, budget)) {
      const tag = token.kind === XmlTokenKind.CLOSE ? '' : xml.slice(token.start, token.end);
      const type = readAttribute(tag, 'Type')?.split('/').at(-1) ?? '';
      const dialect = known?.get(type);
      const target = readAttribute(tag, 'Target');
      if (dialect && target !== null && readAttribute(tag, 'TargetMode') !== 'External') {
        // An absolute target starts at the package root, a relative one at the source's folder.
        const name = posix.join(target.startsWith('/') ? '' : folder, target);
        parts.set(name.replace(/^\//u, ''), dialect);
        main = source === ROOT_RELATIONSHIPS ? name.replace(/^\//u, '') : main;
      }
    }
  }
  if (format === FileFormat.DOCX && !reader.paths.includes(main)) {
    throw TranslationError.corrupt();
  }
  return parts;
}

/** Column names of tables and pivots must keep matching their header cells. */
async function headerNames(reader: PackageReader, budget: XmlBudget): Promise<ReadonlySet<string>> {
  const names = new Set<string>();
  for (const part of reader.paths.filter((item) => HEADER_NAME_PARTS.test(item))) {
    const xml = await reader.text(part);
    for (const token of tokenizeXml(xml, budget)) {
      const local = token.name.slice(token.name.indexOf(':') + 1);
      if (token.kind !== XmlTokenKind.CLOSE && HEADER_NAME_ELEMENTS.has(local)) {
        const name = readAttribute(xml.slice(token.start, token.end), 'name');
        if (name !== null) {
          names.add(name);
        }
      }
    }
  }
  return names;
}

function slotEdits(xml: string, paragraph: ScannedParagraph, texts: readonly string[]): XmlEdit[] {
  return paragraph.groups.flatMap((group, groupIndex) =>
    group.flatMap((slot, slotIndex) => {
      const value = slotIndex === 0 ? (texts.at(groupIndex) ?? '') : '';
      const edits = [{ start: slot.openEnd, end: slot.closeStart, value: escapeXmlText(value) }];
      if (value !== value.trim()) {
        const tag = xml.slice(slot.openStart, slot.openEnd);
        const next = withAttribute(tag, 'xml:space', 'preserve');
        edits.push({ start: slot.openStart, end: slot.openEnd, value: next });
      }
      return edits;
    }),
  );
}

/** A paragraph without letters goes with the document: only its side changes. */
function directionEdits(
  part: ScannedPart,
  paragraph: ScannedParagraph,
  after: string,
  turn: DocumentTurn,
  frame: DrawingFrame | undefined,
): XmlEdit[] {
  const reads = readsRtl(after);
  const rtl = reads ?? turn.after;
  if (rtl === (readsRtl(groupText(paragraph).join('')) ?? turn.before)) {
    return [];
  }
  const isNeutral = reads === null;
  if (part.dialect === WORD_DIALECT) {
    return isNeutral
      ? wordAlignment(part.xml, paragraph, rtl)
      : wordDirection(part.xml, paragraph, rtl);
  }
  const how = { rtl, isNeutral, isCentred: frame?.isCentred ?? false };
  return part.dialect === DRAWING_DIALECT ? drawingDirection(part.xml, paragraph, how) : [];
}

/** XLSX shows columns from the side its text reads from. */
function sheetViews(xml: string, rtl: boolean): string {
  // Read once already, within the limit; the edits added little.
  const edits = [...tokenizeXml(xml, { limit: Number.POSITIVE_INFINITY, used: 0 })]
    .filter((token) => token.kind !== XmlTokenKind.CLOSE && token.name.endsWith('sheetView'))
    .map((token) => ({
      start: token.start,
      end: token.end,
      value: withAttribute(xml.slice(token.start, token.end), 'rightToLeft', rtl ? '1' : '0'),
    }));
  return applyEdits(xml, edits);
}

function notesFor(
  format: FileFormat,
  paths: readonly string[],
  parts: readonly ScannedPart[],
): TranslationNote[] {
  const notes: TranslationNote[] = [];
  if (paths.some((path) => CHART_PARTS.test(path))) {
    notes.push(TranslationNote.CHART_TEXT_KEPT);
  }
  if (paths.some((path) => MEDIA_PARTS.test(path))) {
    notes.push(TranslationNote.IMAGE_TEXT_KEPT);
  }
  if (format !== FileFormat.XLSX) {
    return notes;
  }
  notes.push(TranslationNote.SHEET_NAMES_KEPT);
  if (parts.some((part) => WORKSHEET_PARTS.test(part.path) && FORMULA_TAG.test(part.xml))) {
    notes.push(TranslationNote.FORMULAS_UNCHECKED);
  }
  return notes;
}

function rewrite(
  part: ScannedPart,
  units: ReadonlyMap<ScannedParagraph, number>,
  translations: readonly (readonly string[])[],
  turn: DocumentTurn,
): string {
  const flips = turn.before !== turn.after;
  const frames =
    part.dialect === DRAWING_DIALECT ? drawingFrames(part.xml, turn.centresTitles) : [];
  let frame = -1;
  const edits = part.paragraphs.flatMap((paragraph) => {
    while ((frames[frame + 1]?.start ?? Number.POSITIVE_INFINITY) < paragraph.openEnd) {
      frame += 1;
    }
    const unit = units.get(paragraph);
    const written = unit === undefined ? undefined : translations.at(unit);
    const texts = written ?? groupText(paragraph);
    const isSame = texts.join('\0') === groupText(paragraph).join('\0');
    const text = texts.join('');
    const marks = part.dialect === WORD_DIALECT ? complexMarks(part.xml, paragraph, text) : [];
    return [
      ...(isSame ? [] : [...slotEdits(part.xml, paragraph, texts), ...marks]),
      // eslint-disable-next-line security/detect-object-injection -- numeric index, -1 is none
      ...directionEdits(part, paragraph, text, turn, frames[frame]),
    ];
  });
  return applyEdits(part.xml, flips ? [...edits, ...tableDirection(part.xml, turn.after)] : edits);
}

async function writeParts(
  format: FileFormat,
  reader: PackageReader,
  parts: readonly ScannedPart[],
  units: ReadonlyMap<ScannedParagraph, number>,
  translations: readonly (readonly string[])[],
  centresTitles: boolean,
): Promise<Buffer> {
  const after = isMostlyRtl(translations.map((texts) => texts.join('')).join(' '));
  const before = [...units.keys()].map((paragraph) => groupText(paragraph).join('')).join(' ');
  const turn = { before: isMostlyRtl(before), after, centresTitles };
  const flips = format === FileFormat.XLSX && after !== turn.before;
  const changed = new Map<string, string>();
  for (const part of parts) {
    let xml = rewrite(part, units, translations, turn);
    if (flips && WORKSHEET_PARTS.test(part.path)) {
      xml = sheetViews(xml, after);
    }
    if (xml !== part.xml) {
      changed.set(part.path, xml);
    }
  }
  return reader.build(changed);
}

async function scanParts(
  format: FileFormat,
  reader: PackageReader,
  budget: XmlBudget,
): Promise<ScannedPart[]> {
  const linked = await linkedParts(format, reader, budget);
  const parts: ScannedPart[] = [];
  for (const name of [...reader.paths].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  )) {
    const dialect = linked.get(name) ?? dialectByName(format, name);
    if (dialect) {
      const xml = await reader.text(name);
      const paragraphs = scanParagraphs(xml, dialect, budget);
      parts.push({ path: name, xml, dialect, paragraphs });
    }
  }
  return parts;
}

export async function openOoxml(
  bytes: Buffer,
  format: FileFormat,
  bounds: OoxmlBounds,
): Promise<OpenedDocument> {
  const reader = await openPackage(bytes, bounds);
  if (!reader.paths.some((name) => name.startsWith(rootFolder(format)))) {
    throw TranslationError.corrupt();
  }
  const budget: XmlBudget = { limit: bounds.maxXmlElements, used: 0 };
  const parts = await scanParts(format, reader, budget);
  const kept = format === FileFormat.XLSX ? await headerNames(reader, budget) : new Set<string>();
  const units = new Map<ScannedParagraph, number>();
  let keptAny = false;
  const paragraphs = parts.flatMap((part) => part.paragraphs);
  for (const paragraph of paragraphs) {
    if (kept.has(groupText(paragraph).join(''))) {
      keptAny = true;
    } else {
      units.set(paragraph, units.size);
    }
  }
  const notes = notesFor(format, reader.paths, parts);
  const centresTitles =
    reader.paths.includes(SLIDE_MASTER) && CENTRED_TITLES.test(await reader.text(SLIDE_MASTER));
  return {
    units: [...units.keys()].map((paragraph) => ({ parts: groupText(paragraph) })),
    notes: keptAny ? [...notes, TranslationNote.TABLE_HEADERS_KEPT] : notes,
    texts: (translations) =>
      paragraphs.map((paragraph) => {
        const unit = units.get(paragraph);
        const written = unit === undefined ? undefined : translations.at(unit);
        return (written ?? groupText(paragraph)).join('');
      }),
    write: (translations) => writeParts(format, reader, parts, units, translations, centresTitles),
  };
}
