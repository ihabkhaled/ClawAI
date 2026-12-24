import {
  FileEngineId,
  FileFormat,
  FileInputFamily,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import type { FileRouteReplyKey } from '../types/file-route-reply.types';

/** Several inputs in one job, each answered or named as missed. The others take one, or a MERGE. */
export const BATCH_ENGINES: ReadonlySet<FileEngineId> = new Set([
  FileEngineId.ARCHIVE,
  FileEngineId.AUDIO,
  FileEngineId.DATA,
  FileEngineId.IMAGE,
  FileEngineId.OCR,
  FileEngineId.VIDEO,
]);

/** Exactly two inputs that belong together. */
export const PAIR_ENGINES: ReadonlySet<FileEngineId> = new Set([
  FileEngineId.COMPARE,
  FileEngineId.MAIL_MERGE,
]);

/** Decide which engine does the whole job, so they are placed before the others. */
export const WHOLE_JOB_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.COMPARE,
  FileOpType.MAIL_MERGE,
  FileOpType.TRANSLATE,
  FileOpType.MERGE,
]);

/** Name a place in the source: page 2 of a new layout is not page 2 of the file the user has. */
export const SOURCE_PLACE_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.PAGES,
  FileOpType.REORDER,
  FileOpType.SHEETS,
  FileOpType.ENTRIES,
  FileOpType.FRAMES,
]);

/** Make sense on the source before its content goes anywhere else. */
export const FIRST_OPS: ReadonlySet<FileOpType> = new Set([
  ...SOURCE_PLACE_OPS,
  FileOpType.COLUMNS,
  FileOpType.FILTER,
  FileOpType.SORT,
  FileOpType.DEDUPE,
  FileOpType.TRIM,
  FileOpType.CROP,
  FileOpType.ROTATE,
  FileOpType.SPEED,
  FileOpType.VOLUME,
  FileOpType.MUTE,
  FileOpType.SPLIT,
]);

/** Change the finished file, so they come last whenever its type allows it. */
export const LAST_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.PASSWORD,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
  FileOpType.PAGE_NUMBERS,
  FileOpType.WATERMARK,
  FileOpType.RESIZE,
  FileOpType.SPLIT,
]);

/** Asks the capability matrix whether a type can be locked; it carries no password. */
export const LOCK_OP: FileOp = {
  type: FileOpType.PASSWORD,
  passwordRef: '',
  mode: FilePasswordMode.ADD,
};

/** A writer can follow these while it writes. */
export const WRITER_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.TRANSLATE,
  FileOpType.COLUMNS,
  FileOpType.FILTER,
  FileOpType.SORT,
  FileOpType.DEDUPE,
  FileOpType.SHEETS,
]);

/** Of content that does not exist yet, a writer decides the pages too. */
export const NEW_CONTENT_OPS: ReadonlySet<FileOpType> = new Set([
  ...WRITER_OPS,
  FileOpType.PAGES,
  FileOpType.REORDER,
]);

/** Tables: changed by the data engine or by exact replacement, never typed again by a model. */
export const TABLE_EDIT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

/** Of those, the ones that are plain text and accepted as text by file-service. */
export const REPLACEABLE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
]);

/** Tables a translation reaches as a workbook, which has a translator that keeps every cell. */
export const SHEET_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.XLSX,
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.ODS,
]);

/** Have words a change can be asked of. */
export const WORDED_FAMILIES = [
  FileInputFamily.TEXT,
  FileInputFamily.DOCUMENT,
  FileInputFamily.SPREADSHEET,
  FileInputFamily.PRESENTATION,
  FileInputFamily.PDF,
  FileInputFamily.DATA,
] as const;

/** One input is enough to merge: its own sheets, slides or entries. */
export const MERGES_ALONE = [
  FileInputFamily.SPREADSHEET,
  FileInputFamily.DATA,
  FileInputFamily.PRESENTATION,
  FileInputFamily.ARCHIVE,
] as const;

/** Asked about when the wanted type cannot take the whole request, likeliest first. */
export const FALLBACK_OFFERS: readonly FileFormat[] = [
  FileFormat.PDF,
  FileFormat.ZIP,
  FileFormat.DOCX,
  FileFormat.XLSX,
];

// invariant(wire): how often a rendered file is asked for; the turn's own time limit ends the wait.
export const RENDER_POLL_MS = 1_000;

// invariant(security): the longest stored file name shown to a writer.
export const SHOWN_NAME_MAX_CHARS = 200;

// invariant(unit): seconds in a minute
export const SECONDS_PER_MINUTE = 60;
// invariant(unit): seconds in an hour
export const SECONDS_PER_HOUR = 3_600;

/** `FileJobInfo.notes` codes of the media engines, each said by the reply text of the same name. */
export const MEDIA_NOTE_KEYS: readonly FileRouteReplyKey[] = ['trackLeftOut', 'soundUnreadable'];
