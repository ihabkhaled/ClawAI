import { readFile, writeFile } from 'node:fs/promises';

import { FileErrorCode } from '@claw/shared-types';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  type PDFObject,
  PDFStream,
  PDFString,
} from 'pdf-lib';

import { fail } from './pdf-failure';
import { BANNED_ACTIONS, BANNED_ANNOTATIONS, SAFE_URI_PATTERN } from './pdf.constants';
import type { PdfSanitiseReport } from './pdf.types';

/**
 * Loads a plain (already decrypted) PDF. An object pdf-lib cannot read would be copied through as
 * raw bytes nobody inspected, so it refuses the file instead.
 */
export async function loadPdf(file: string): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(await readFile(file), {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
  } catch {
    return fail(FileErrorCode.SOURCE_CORRUPT);
  }
}

export async function savePdf(document: PDFDocument, file: string): Promise<void> {
  await writeFile(
    file,
    await document.save({ useObjectStreams: false, updateFieldAppearances: false }),
  );
}

function valueOf(dict: PDFDict, key: string): PDFObject | undefined {
  return dict.lookup(PDFName.of(key));
}

function nameOf(dict: PDFDict, key: string): string {
  const value = valueOf(dict, key);
  return value instanceof PDFName ? value.decodeText() : '';
}

function isBannedAction(dict: PDFDict): boolean {
  const type = nameOf(dict, 'S');
  if (BANNED_ACTIONS.includes(type)) {
    return true;
  }
  if (type !== 'URI') {
    return false;
  }
  const uri = valueOf(dict, 'URI');
  const text = uri instanceof PDFString || uri instanceof PDFHexString ? uri.decodeText() : '';
  return !SAFE_URI_PATTERN.test(text);
}

/** `AA` is a dictionary of actions. A resource may also be called `AA`, so the shape decides. */
function isActionMap(value: PDFObject | undefined): boolean {
  if (!(value instanceof PDFDict)) {
    return false;
  }
  return value.values().every((entry) => {
    const action = value.context.lookup(entry);
    // An already emptied (banned) action still marks the map it sits in.
    return action instanceof PDFDict && (action.has(PDFName.of('S')) || action.keys().length === 0);
  });
}

function isNameTree(value: PDFObject | undefined): boolean {
  return (
    value instanceof PDFDict && (value.has(PDFName.of('Names')) || value.has(PDFName.of('Kids')))
  );
}

/** Which keys of this dictionary start something by themselves or carry a file. */
function activeKeys(dict: PDFDict): string[] {
  const checks: readonly [string, boolean][] = [
    ['OpenAction', valueOf(dict, 'OpenAction') !== undefined],
    ['AA', isActionMap(valueOf(dict, 'AA'))],
    ['JavaScript', isNameTree(valueOf(dict, 'JavaScript'))],
    ['EmbeddedFiles', isNameTree(valueOf(dict, 'EmbeddedFiles'))],
    ['EF', valueOf(dict, 'EF') instanceof PDFDict],
    ['AF', valueOf(dict, 'AF') instanceof PDFArray],
    ['XFA', valueOf(dict, 'XFA') !== undefined && dict.has(PDFName.of('Fields'))],
  ];
  return checks.filter(([, present]) => present).map(([key]) => key);
}

function isBannedAnnotation(value: PDFObject | undefined): boolean {
  return value instanceof PDFDict && BANNED_ANNOTATIONS.includes(nameOf(value, 'Subtype'));
}

function cleanDict(dict: PDFDict, report: PdfSanitiseReport): void {
  if (isBannedAction(dict)) {
    for (const key of dict.keys()) {
      dict.delete(key);
    }
    report.removed += 1;
    return;
  }
  for (const key of activeKeys(dict)) {
    report.hadXfa ||= key === 'XFA';
    dict.delete(PDFName.of(key));
    report.removed += 1;
  }
}

function cleanArray(array: PDFArray, report: PdfSanitiseReport): void {
  for (let index = array.size() - 1; index >= 0; index -= 1) {
    if (isBannedAnnotation(array.lookup(index))) {
      array.remove(index);
      report.removed += 1;
    }
  }
}

/** Walks every object once. An explicit stack: a hostile file nests as deep as it likes. */
function walk(document: PDFDocument, report: PdfSanitiseReport): void {
  const stack: PDFObject[] = document.context.enumerateIndirectObjects().map(([, value]) => value);
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    if (item instanceof PDFStream) {
      stack.push(item.dict);
    } else if (item instanceof PDFDict) {
      cleanDict(item, report);
      for (const value of item.values()) {
        stack.push(value);
      }
    } else if (item instanceof PDFArray) {
      cleanArray(item, report);
      for (const value of item.asArray()) {
        stack.push(value);
      }
    }
  }
}

function dropMetadata(document: PDFDocument): void {
  delete document.context.trailerInfo.Info;
  for (const [, value] of document.context.enumerateIndirectObjects()) {
    const dict = value instanceof PDFStream ? value.dict : value;
    if (dict instanceof PDFDict) {
      dict.delete(PDFName.of('Metadata'));
      dict.delete(PDFName.of('PieceInfo'));
    }
  }
}

/**
 * Removes scripts, automatic and outside actions, embedded files and media from the document, and
 * the author/device metadata unless asked to keep it. The caller rewrites the file with qpdf, which
 * drops everything no longer referenced.
 */
export function sanitise(document: PDFDocument, keepMetadata: boolean): PdfSanitiseReport {
  const report: PdfSanitiseReport = { removed: 0, hadXfa: false };
  walk(document, report);
  if (!keepMetadata) {
    dropMetadata(document);
  }
  return report;
}
