/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { FileErrorCode, FileFormat, type FileOp, FileOpType } from '@claw/shared-types';
import type { Document } from '@xmldom/xmldom';

import {
  CUSTOM_PROPERTIES_PART,
  DOCX_TEXT_PART_PATTERN,
  IDENTITY_PROPERTIES,
  PROPERTY_PARTS,
  ROOT_RELS_PART,
} from '../constants/office-edit.constants';
import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { EditOp, OfficePackage, OpOf } from '../types/office-edit.types';
import { assertUnlocked } from './locked.utility';
import { deleteLines } from './delete-lines.utility';
import { appendTableRow, applyParagraphOp } from './paragraph.utility';
import { dropUnreachableParts } from './relationships.utility';
import { applySheetOp } from './sheet.utility';
import { arrangeSlides, slideTextParts } from './slides.utility';
import { replaceInPart, searchPattern } from './text.utility';
import { elements, readPart, writePart } from './xml.utility';

function wrongType(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.WRONG_DOCUMENT_TYPE);
}

/** The parts that hold visible text, or those of one slide. */
function textParts(pack: OfficePackage, format: FileFormat, slide?: number): string[] {
  if (format === FileFormat.PPTX) {
    return slideTextParts(pack, slide);
  }
  if (slide !== undefined) {
    throw wrongType();
  }
  return [...pack.keys()].filter((name) =>
    format === FileFormat.DOCX
      ? DOCX_TEXT_PART_PATTERN.test(name)
      : name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/u.test(name),
  );
}

/** Renaming a table's header cell without its column definition corrupts the workbook. */
function assertNoTableHeader(pack: OfficePackage, pattern: RegExp): void {
  const isHeader = [...pack.keys()]
    .filter((name) => /^xl\/tables\/[^/]+\.xml$/u.test(name))
    .flatMap((name) => elements(readPart(pack, name), 'tableColumn'))
    .some((column) => (column.getAttribute('name') ?? '').search(pattern) >= 0);
  if (isHeader) {
    throw new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
  }
}

function replaceText(
  pack: OfficePackage,
  format: FileFormat,
  op: OpOf<EditOpKind.REPLACE_TEXT>,
): void {
  const pattern = searchPattern(op.find, op.matchCase ?? true, op.wholeWord ?? false);
  const names = new Set(format === FileFormat.XLSX ? ['si', 'is'] : ['p']);
  if (format === FileFormat.XLSX) {
    assertNoTableHeader(pack, pattern);
  }
  let total = 0;
  for (const part of textParts(pack, format, op.slide)) {
    const document = readPart(pack, part);
    const count = replaceInPart(document, names, pattern, op.replace);
    if (count > 0) {
      writePart(pack, part, document);
      total += count;
    }
  }
  if (total === 0) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_NOT_FOUND);
  }
}

/** Paragraph and table ops work on the body of a Word file, or on slides (not their notes). */
function withBodies(
  pack: OfficePackage,
  format: FileFormat,
  slide: number | undefined,
  change: (documents: Document[]) => void,
): void {
  if (format === FileFormat.XLSX || (format === FileFormat.DOCX && slide !== undefined)) {
    throw wrongType();
  }
  const names =
    format === FileFormat.PPTX
      ? textParts(pack, format, slide).filter((name) => name.startsWith('ppt/slides/'))
      : ['word/document.xml'];
  const parts = names.map((name) => ({ name, document: readPart(pack, name) }));
  change(parts.map((part) => part.document));
  for (const part of parts) {
    writePart(pack, part.name, part.document);
  }
}

export function applyEditOp(pack: OfficePackage, format: FileFormat, op: EditOp): void {
  assertUnlocked(pack, format, op);
  switch (op.kind) {
    case EditOpKind.REPLACE_TEXT: {
      replaceText(pack, format, op);
      return;
    }
    case EditOpKind.SET_PARAGRAPH:
    case EditOpKind.DELETE_PARAGRAPH:
    case EditOpKind.INSERT_AFTER: {
      withBodies(pack, format, op.slide, (documents) => applyParagraphOp(documents, op));
      return;
    }
    case EditOpKind.APPEND_TABLE_ROW: {
      withBodies(pack, format, op.slide, (documents) => appendTableRow(documents, op));
      return;
    }
    case EditOpKind.SET_CELL:
    case EditOpKind.APPEND_ROWS:
    case EditOpKind.FREEZE_PANES: {
      if (format !== FileFormat.XLSX) {
        throw wrongType();
      }
      applySheetOp(pack, op);
      return;
    }
    case EditOpKind.DELETE_ROWS:
    case EditOpKind.DELETE_COLUMNS: {
      if (format !== FileFormat.XLSX) {
        throw wrongType();
      }
      deleteLines(pack, op);
    }
  }
}

/** Excel notes the folder a workbook was saved in, and with it the name of the account. */
function forgetFolder(pack: OfficePackage): number {
  if (!pack.get('xl/workbook.xml')?.includes('absPath')) {
    return 0;
  }
  const document = readPart(pack, 'xl/workbook.xml');
  const found = elements(document, 'absPath');
  for (const node of found) {
    node.parentNode?.removeChild(node);
  }
  writePart(pack, 'xl/workbook.xml', document);
  return found.length;
}

/** Removes who-and-where properties; title, dates and content stay. Returns how many it removed. */
function removeMetadata(pack: OfficePackage): number {
  let removed = 0;
  for (const part of PROPERTY_PARTS.filter((name) => pack.has(name))) {
    const document = readPart(pack, part);
    for (const node of Array.from(document.getElementsByTagName('*'))) {
      if (IDENTITY_PROPERTIES.has(node.localName ?? '') && node.textContent) {
        node.textContent = '';
        removed += 1;
      }
    }
    writePart(pack, part, document);
  }
  removed += forgetFolder(pack);
  if (pack.has(CUSTOM_PROPERTIES_PART)) {
    const relations = readPart(pack, ROOT_RELS_PART);
    for (const node of elements(relations, 'Relationship')) {
      if (node.getAttribute('Target')?.endsWith(CUSTOM_PROPERTIES_PART)) {
        node.parentNode?.removeChild(node);
      }
    }
    writePart(pack, ROOT_RELS_PART, relations);
    dropUnreachableParts(pack);
    removed += 1;
  }
  return removed;
}

/** One op of the shared contract: slides (pptx), metadata (all three). False when it changed nothing. */
export function applyFileOp(pack: OfficePackage, format: FileFormat, op: FileOp): boolean {
  if (op.type === FileOpType.METADATA) {
    return !op.keep && removeMetadata(pack) > 0;
  }
  if (format !== FileFormat.PPTX) {
    throw wrongType();
  }
  assertUnlocked(pack, format, null);
  arrangeSlides(pack, op);
  return true;
}
