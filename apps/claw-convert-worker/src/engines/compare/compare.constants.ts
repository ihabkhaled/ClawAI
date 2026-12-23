import { FileFormat } from '@claw/shared-types';

export const TEXT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
  FileFormat.TEX,
  FileFormat.IPYNB,
  FileFormat.ICS,
  FileFormat.VCF,
  FileFormat.SQL,
  FileFormat.SRT,
  FileFormat.VTT,
]);

export const DOCUMENT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.PDF,
  FileFormat.DOCX,
  FileFormat.ODT,
  FileFormat.PPTX,
  FileFormat.ODP,
]);

export const DATA_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.XLSX,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

export const REPORT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
  FileFormat.DOCX,
  FileFormat.CSV,
  FileFormat.JSON,
  FileFormat.XLSX,
]);

export const RTL_LOCALES: ReadonlySet<string> = new Set(['ar', 'fa']);

/** Between the parts of a place, and between an old and a new position. */
export const PLACE_SIGNS = {
  ltr: { comma: ', ', arrow: '→' },
  rtl: { comma: '، ', arrow: '←' },
} as const;

export const ENCRYPTED_OFFICE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);

export const DTD_PATTERN = /<!DOCTYPE|<!ENTITY/i;

// invariant(security): deeper nesting than any real office document, so only a hostile file has it
export const MAX_XML_DEPTH = 200;

/** invariant(wire): the XLSX limit of characters in one cell. */
export const XLSX_MAX_CELL_CHARS = 32_767;

export const ZIP_ENCRYPTED_BIT = 1;

/** Characters XML 1.0 does not allow. */
// oxlint-disable-next-line no-control-regex
export const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
