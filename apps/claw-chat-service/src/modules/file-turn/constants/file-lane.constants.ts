import { FileFormat, FileInputFamily, LinkFileFormat } from '@claw/shared-types';

import { FileGenerationKind } from '../enums/file-generation-kind.enum';

/** Text that already exists, laid out as is by file-generation-service. */
export const TEXT_RENDER_KINDS: ReadonlyMap<FileFormat, FileGenerationKind> = new Map([
  [FileFormat.TXT, FileGenerationKind.DOCUMENT],
  [FileFormat.MD, FileGenerationKind.DOCUMENT],
  [FileFormat.HTML, FileGenerationKind.DOCUMENT],
  [FileFormat.PDF, FileGenerationKind.DOCUMENT],
  [FileFormat.DOCX, FileGenerationKind.DOCUMENT],
  [FileFormat.EPUB, FileGenerationKind.NICHE],
  [FileFormat.ODT, FileGenerationKind.NICHE],
  [FileFormat.RTF, FileGenerationKind.NICHE],
]);

/** Laid out as is only when the text holds a table; else a writer has to make one. */
export const TABLE_FORMATS: ReadonlySet<FileFormat> = new Set([FileFormat.XLSX, FileFormat.CSV]);

/** What a writer model can make, and which renderer turns its text into the file. */
export const WRITER_KINDS: ReadonlyMap<FileFormat, FileGenerationKind> = new Map([
  [FileFormat.TXT, FileGenerationKind.DOCUMENT],
  [FileFormat.MD, FileGenerationKind.DOCUMENT],
  [FileFormat.HTML, FileGenerationKind.DOCUMENT],
  [FileFormat.PDF, FileGenerationKind.DOCUMENT],
  [FileFormat.DOCX, FileGenerationKind.DOCUMENT],
  [FileFormat.XLSX, FileGenerationKind.DOCUMENT],
  [FileFormat.PPTX, FileGenerationKind.DOCUMENT],
  [FileFormat.CSV, FileGenerationKind.DOCUMENT],
  [FileFormat.JSON, FileGenerationKind.DOCUMENT],
  [FileFormat.ZIP, FileGenerationKind.PROJECT],
  [FileFormat.ICS, FileGenerationKind.NICHE],
  [FileFormat.VCF, FileGenerationKind.NICHE],
  [FileFormat.SRT, FileGenerationKind.NICHE],
  [FileFormat.VTT, FileGenerationKind.NICHE],
  [FileFormat.IPYNB, FileGenerationKind.NICHE],
  [FileFormat.TEX, FileGenerationKind.NICHE],
  [FileFormat.EPUB, FileGenerationKind.NICHE],
  [FileFormat.STL, FileGenerationKind.NICHE],
  [FileFormat.ODT, FileGenerationKind.NICHE],
  [FileFormat.RTF, FileGenerationKind.NICHE],
  [FileFormat.PNG, FileGenerationKind.VISUAL],
  [FileFormat.SVG, FileGenerationKind.VISUAL],
]);

/** Data files no writer types well: it writes JSON and the converter makes the file from it. */
export const WRITTEN_AS_JSON_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TSV,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.SQL,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

/** Niche files whose text is written as Markdown; the others need a JSON description. */
export const MARKDOWN_NICHE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.EPUB,
  FileFormat.ODT,
  FileFormat.RTF,
]);

/** What the link step (ADR-315) can read the text of and lay out again. */
export const READABLE_FAMILIES: ReadonlySet<FileInputFamily> = new Set([
  FileInputFamily.TEXT,
  FileInputFamily.DOCUMENT,
  FileInputFamily.SPREADSHEET,
  FileInputFamily.PRESENTATION,
  FileInputFamily.PDF,
  FileInputFamily.DATA,
]);

/** A model reads these itself: a recording is transcribed, a photo is looked at. */
export const PERCEIVED_FAMILIES: ReadonlySet<FileInputFamily> = new Set([
  FileInputFamily.AUDIO,
  FileInputFamily.VIDEO,
  FileInputFamily.IMAGE,
]);

/** Drawn or modelled from a description, never copied out of an existing file. */
export const DRAWN_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.PNG,
  FileFormat.SVG,
  FileFormat.STL,
]);

/** Files that are text under their own rules: a writer reads one and writes it again, changed. */
export const REWRITTEN_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.ICS,
  FileFormat.VCF,
  FileFormat.SRT,
  FileFormat.VTT,
  FileFormat.IPYNB,
  FileFormat.TEX,
  FileFormat.ODT,
  FileFormat.RTF,
]);

/** Families whose page design does not survive that. */
export const DESIGNED_FAMILIES: ReadonlySet<FileInputFamily> = new Set([
  FileInputFamily.DOCUMENT,
  FileInputFamily.SPREADSHEET,
  FileInputFamily.PRESENTATION,
  FileInputFamily.PDF,
]);

/** What the text of a stored file is laid out as with no model. A table or slides out of it is not. */
export const LAID_OUT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.PDF,
  FileFormat.DOCX,
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
]);

export const LINK_TEXT_FORMATS: ReadonlyMap<FileFormat, LinkFileFormat> = new Map([
  [FileFormat.PDF, LinkFileFormat.PDF],
  [FileFormat.DOCX, LinkFileFormat.DOCX],
  [FileFormat.TXT, LinkFileFormat.TXT],
  [FileFormat.MD, LinkFileFormat.MD],
  [FileFormat.HTML, LinkFileFormat.HTML],
  [FileFormat.CSV, LinkFileFormat.CSV],
  [FileFormat.JSON, LinkFileFormat.JSON],
  [FileFormat.XLSX, LinkFileFormat.XLSX],
  [FileFormat.PPTX, LinkFileFormat.PPTX],
]);

/** Data typed into a message, by the type the converter reads. */
export const PASTED_DATA_OUTPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.XLSX,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.SQL,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

export const ARCHIVE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
  FileFormat.TAR,
  FileFormat.TAR_GZ,
]);

/** Moving pictures made out of pictures and sound: file work, not video generation. */
export const MOVING_FORMATS: ReadonlySet<FileFormat | null> = new Set([
  FileFormat.MP4,
  FileFormat.WEBM,
  FileFormat.MOV,
  FileFormat.GIF,
]);

/** What the archive step (ADR-312) makes by itself, with its password rules. */
export const ARCHIVE_STEP_FORMATS: ReadonlySet<string> = new Set([
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
  'same',
]);

export const DATA_FAMILIES = [FileInputFamily.DATA, FileInputFamily.SPREADSHEET] as const;

/** A drawing made from words has one picture type. */
export const DRAWN_AS_PNG: ReadonlySet<FileFormat> = new Set([FileFormat.JPG, FileFormat.WEBP]);

/** Pictures no program writes back: a copy "in the same format" is made as a JPG. */
export const READ_ONLY_FORMATS: ReadonlySet<FileFormat> = new Set([FileFormat.HEIC]);
