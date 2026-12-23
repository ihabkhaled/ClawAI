import type { pdfSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileErrorCode, FileErrorParams, FileJob, FileJobOutput } from '@claw/shared-types';
import type { PDFDropdown, PDFOptionList, PDFTextField } from 'pdf-lib';

export type PdfSettingValues = SettingValuesOf<typeof pdfSettings>;

export type PdfSession = {
  job: FileJob;
  values: PdfSettingValues;
  /** Intermediate files. */
  tmpDir: string;
  /** Delivered files. */
  outDir: string;
  /** Epoch milliseconds after which no further program starts. */
  deadline: number;
  /** Counter behind every file name the engine makes. */
  next: number;
};

export type PdfDocumentState = { path: string; pages: number };

export type PdfSanitiseReport = { removed: number; hadXfa: boolean };

export type PdfFailureDetails = { errorCode: FileErrorCode; errorParams?: FileErrorParams };

export type PdfFormRow = ReadonlyMap<string, string>;

/** A form field whose value is written out. */
export type PdfWordField = PDFTextField | PDFDropdown | PDFOptionList;

/** Words drawn as a picture on nothing; its size is in points. */
export type DrawnWords = { png: Buffer; width: number; height: number };

/** A page as a reader sees it, and where a point on screen is on the paper. */
export type PdfVisiblePage = {
  turn: number;
  width: number;
  height: number;
  place: (right: number, up: number) => { x: number; y: number };
};

/** What a lossy compression does to every photo. */
export type PdfImageQuality = { edge: number; quality: number };

export type PdfWritten = { outputs: FileJobOutput[]; isLossy: boolean };
