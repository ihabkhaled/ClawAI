import { FileErrorCode, FileFormat, FileLossNote, type FileOcrReport } from '@claw/shared-types';

import { ANY_DIGIT, FIRST_LETTER, LETTERS, MAX_PLACE, MAX_PLACES } from './ocr.constants';
import { OcrRefusal } from './ocr.error';
import { meanConfidence } from './ocr-tsv.utility';
import type { OcrPageResult, OcrSettingValues, OcrTable, OcrUncertainCell } from './ocr.types';

/** `C2`, and `2!C2` when there is more than one sheet: 0-based sheet, row and column. */
export function cellName(sheet: number | null, row: number, column: number): string {
  let letters = '';
  for (let left = column + 1; left > 0; left = Math.floor((left - 1) / LETTERS)) {
    letters = String.fromCharCode(FIRST_LETTER + ((left - 1) % LETTERS)) + letters;
  }
  return `${sheet === null ? '' : `${String(sheet + 1)}!`}${letters}${String(row + 1)}`;
}

/** The cells to check by eye, in the order of the sheets. */
export function uncertainCells(
  tables: readonly OcrTable[],
  { warnConfidence }: Pick<OcrSettingValues, 'warnConfidence'>,
): OcrUncertainCell[] {
  const sheets = tables.filter((table) => table.rows.length > 0);
  return sheets.flatMap((table, sheet) =>
    table.rows.flatMap((row, line) =>
      row.flatMap((cell, column) =>
        cell !== null && (cell.isDoubtful || cell.confidence < warnConfidence)
          ? [{ ...cell, place: cellName(sheets.length > 1 ? sheet : null, line, column) }]
          : [],
      ),
    ),
  );
}

/** Where the numbers of the tables stand that may be misread. */
export function cellsToCheck(tables: readonly OcrTable[], settings: OcrSettingValues): string[] {
  return uncertainCells(tables, settings)
    .filter(({ text, isDoubtful }) => isDoubtful || ANY_DIGIT.test(text))
    .map(({ place }) => place);
}

/** The same for running text: the numbers as they were read. */
export function wordsToCheck(pages: readonly OcrPageResult[]): string[] {
  return pages.flatMap(({ words }) =>
    words.filter((word) => word.isDoubtful === true).map(({ text }) => text.slice(0, MAX_PLACE)),
  );
}

export function reportOf(
  pages: readonly OcrPageResult[],
  toCheck: readonly string[],
  settings: OcrSettingValues,
): FileOcrReport {
  const read = pages.filter((page) => page.confidence !== null);
  const languages = read.flatMap((page) => page.languages ?? []);
  const doubtful = read.filter(
    (page) => page.words.length > 0 && (page.confidence ?? 0) < settings.warnConfidence,
  );
  return {
    confidence: read.length === 0 ? null : meanConfidence(read.flatMap((page) => page.words)),
    languages: [...new Set(languages)],
    recognisedPages: read.length,
    textLayerPages: pages.length - read.length,
    lowConfidencePages: doubtful.map((page) => page.page),
    emptyPages: pages.filter((page) => page.text === '').map((page) => page.page),
    ...(toCheck.length > 0 && {
      numbersToCheck: { count: toCheck.length, places: toCheck.slice(0, MAX_PLACES) },
    }),
  };
}

/** No text, or text too doubtful to hand over. */
export function assertReadable(
  pages: readonly OcrPageResult[],
  report: FileOcrReport,
  settings: OcrSettingValues,
): void {
  if (pages.every((page) => page.text === '')) {
    throw new OcrRefusal(FileErrorCode.VERIFY_FAILED, { check: 'ocr_no_text' });
  }
  // With pages of real text beside them, doubtful pages are delivered and named instead.
  const { confidence, textLayerPages } = report;
  if (confidence !== null && textLayerPages === 0 && confidence < settings.minConfidence) {
    throw new OcrRefusal(FileErrorCode.VERIFY_FAILED, {
      check: 'ocr_confidence',
      got: confidence,
      limit: settings.minConfidence,
    });
  }
}

export function lossNotesOf(
  output: FileFormat,
  report: FileOcrReport,
  settings: OcrSettingValues,
): FileLossNote[] {
  const reflowed = output === FileFormat.PDF ? [] : [FileLossNote.LAYOUT, FileLossNote.FORMATTING];
  const doubtful =
    report.confidence !== null &&
    (report.confidence < settings.warnConfidence || report.lowConfidencePages.length > 0);
  return [...reflowed, ...(doubtful ? [FileLossNote.QUALITY] : [])];
}
