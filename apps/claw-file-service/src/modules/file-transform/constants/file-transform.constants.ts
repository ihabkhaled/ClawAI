import { FILE_FORMAT_FAMILY, FileFormat, FileInputFamily } from '@claw/shared-types';

import {
  MIME_TYPE_DOCX,
  MIME_TYPE_EPUB,
  MIME_TYPE_ODP,
  MIME_TYPE_ODS,
  MIME_TYPE_ODT,
  MIME_TYPE_PARQUET,
  MIME_TYPE_PDF,
  MIME_TYPE_PPTX,
  MIME_TYPE_XLSX,
} from '../../files/constants/file-processing.constants';

/** The type an output of each format is checked, stored and downloaded as. */
const FORMAT_MIME: Readonly<Record<FileFormat, string>> = {
  [FileFormat.TXT]: 'text/plain',
  [FileFormat.MD]: 'text/markdown',
  [FileFormat.HTML]: 'text/html',
  [FileFormat.PDF]: MIME_TYPE_PDF,
  [FileFormat.DOCX]: MIME_TYPE_DOCX,
  [FileFormat.DOC]: 'application/msword',
  [FileFormat.ODT]: MIME_TYPE_ODT,
  [FileFormat.RTF]: 'application/rtf',
  [FileFormat.EPUB]: MIME_TYPE_EPUB,
  [FileFormat.TEX]: 'application/x-tex',
  [FileFormat.IPYNB]: 'application/x-ipynb+json',
  [FileFormat.XLSX]: MIME_TYPE_XLSX,
  [FileFormat.XLS]: 'application/vnd.ms-excel',
  [FileFormat.ODS]: MIME_TYPE_ODS,
  [FileFormat.PPTX]: MIME_TYPE_PPTX,
  [FileFormat.PPT]: 'application/vnd.ms-powerpoint',
  [FileFormat.ODP]: MIME_TYPE_ODP,
  [FileFormat.CSV]: 'text/csv',
  [FileFormat.TSV]: 'text/tab-separated-values',
  [FileFormat.JSON]: 'application/json',
  [FileFormat.YAML]: 'application/yaml',
  [FileFormat.XML]: 'application/xml',
  [FileFormat.TOML]: 'application/toml',
  [FileFormat.SQL]: 'application/sql',
  [FileFormat.PARQUET]: MIME_TYPE_PARQUET,
  [FileFormat.ICS]: 'text/calendar',
  [FileFormat.VCF]: 'text/vcard',
  [FileFormat.STL]: 'model/stl',
  [FileFormat.PNG]: 'image/png',
  [FileFormat.JPG]: 'image/jpeg',
  [FileFormat.WEBP]: 'image/webp',
  [FileFormat.GIF]: 'image/gif',
  [FileFormat.SVG]: 'image/svg+xml',
  [FileFormat.ICO]: 'image/x-icon',
  [FileFormat.HEIC]: 'image/heic',
  [FileFormat.TIFF]: 'image/tiff',
  [FileFormat.BMP]: 'image/bmp',
  [FileFormat.MP3]: 'audio/mpeg',
  [FileFormat.WAV]: 'audio/wav',
  [FileFormat.M4A]: 'audio/mp4',
  [FileFormat.OGG]: 'audio/ogg',
  [FileFormat.OPUS]: 'audio/ogg',
  [FileFormat.FLAC]: 'audio/flac',
  [FileFormat.AAC]: 'audio/aac',
  [FileFormat.MP4]: 'video/mp4',
  [FileFormat.WEBM]: 'video/webm',
  [FileFormat.MOV]: 'video/quicktime',
  [FileFormat.MKV]: 'video/x-matroska',
  [FileFormat.AVI]: 'video/vnd.avi',
  [FileFormat.MPG]: 'video/mpeg',
  [FileFormat.OGV]: 'video/ogg',
  [FileFormat.SRT]: 'application/x-subrip',
  [FileFormat.VTT]: 'text/vtt',
  [FileFormat.ZIP]: 'application/zip',
  [FileFormat.SEVEN_Z]: 'application/x-7z-compressed',
  [FileFormat.TAR]: 'application/x-tar',
  [FileFormat.TAR_GZ]: 'application/gzip',
  [FileFormat.GZ]: 'application/gzip',
  [FileFormat.RAR]: 'application/vnd.rar',
};

/** For lookups by a value from outside. */
export const MIME_BY_FORMAT: ReadonlyMap<string, string> = new Map(Object.entries(FORMAT_MIME));
export const FAMILY_BY_FORMAT: ReadonlyMap<string, FileInputFamily> = new Map(
  Object.entries(FILE_FORMAT_FAMILY),
);
export const UNKNOWN_MIME = 'application/octet-stream';

/** The binary formats the bytes themselves prove, by the type `file-type` reads from them. */
export const FORMAT_BY_DETECTED_MIME: ReadonlyMap<string, FileFormat> = new Map([
  ...Object.entries(FORMAT_MIME).map(([format, mime]): [string, FileFormat] => [
    mime,
    format as FileFormat,
  ]),
  ['image/heif', FileFormat.HEIC],
  ['image/heic-sequence', FileFormat.HEIC],
  ['image/heif-sequence', FileFormat.HEIC],
  ['audio/x-m4a', FileFormat.M4A],
  ['audio/ogg', FileFormat.OGG],
  ['application/ogg', FileFormat.OGG],
  ['video/x-m4v', FileFormat.MP4],
  // Phone clips in 3GP are the same container family as MP4; the worker's reader opens both.
  ['video/3gpp', FileFormat.MP4],
  ['video/3gpp2', FileFormat.MP4],
  // Other names `file-type` gives to AVI, MPEG program and transport streams.
  ['video/x-msvideo', FileFormat.AVI],
  ['video/MP1S', FileFormat.MPG],
  ['video/MP2P', FileFormat.MPG],
  ['video/mp2t', FileFormat.MPG],
  ['video/matroska', FileFormat.MKV],
  ['application/x-rar-compressed', FileFormat.RAR],
  ['application/gzip', FileFormat.GZ],
]);

/** What `file-type` calls the one OGG file that is an Opus recording. */
export const OPUS_IN_OGG_MIME = 'audio/ogg; codecs=opus';

/** An old binary Office file: the bytes say "Office", only the name says which. */
export const LEGACY_OFFICE_MIME = 'application/x-cfb';
export const LEGACY_OFFICE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.DOC,
  FileFormat.XLS,
  FileFormat.PPT,
]);

const TEXT_FAMILIES: ReadonlySet<FileInputFamily | undefined> = new Set([
  FileInputFamily.TEXT,
  FileInputFamily.DATA,
  FileInputFamily.SUBTITLE,
]);

/** Formats with no signature: the name (or the stated type) says which, the bytes only that it is text. */
export const TEXT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.SVG,
  ...Object.values(FileFormat).filter(
    (format) => TEXT_FAMILIES.has(FAMILY_BY_FORMAT.get(format)) && format !== FileFormat.PARQUET,
  ),
]);

/** Other names browsers send for the text formats. */
export const TEXT_FORMAT_BY_MIME: ReadonlyMap<string, FileFormat> = new Map([
  ...[...TEXT_FORMATS].map((format): [string, FileFormat] => [
    MIME_BY_FORMAT.get(format) ?? UNKNOWN_MIME,
    format,
  ]),
  ['text/xml', FileFormat.XML],
  ['text/x-yaml', FileFormat.YAML],
  ['application/x-yaml', FileFormat.YAML],
  ['text/x-toml', FileFormat.TOML],
  ['text/x-sql', FileFormat.SQL],
  ['application/x-latex', FileFormat.TEX],
]);

/** What a pasted text or a server-made plan may be handed over as. */
export const INLINE_TEXT_FORMATS = [
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
] as const;

/** Scanned under a neutral name: the user's own name was checked when the file was stored. */
export const TRANSFORM_SCAN_NAME = 'source';
export const TRANSFORM_STAGING_PREFIX = 'claw-transform-';
export const DEFAULT_OUTPUT_NAME = 'file';
/** A whole archive name such as `photos.tar.gz` loses both parts of its extension. */
export const KNOWN_EXTENSION = /\.(?:tar\.gz|[\p{L}\p{N}]{1,8})$/iu;

/** Control characters and the marks that reverse how a name reads (`cod.exe` shown as `exe.doc`). */
export const HIDDEN_NAME_CHARS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
export const FORBIDDEN_NAME_CHARS = /[<>:"|?*\\/]/gu;
/** The upload check refuses a program extension anywhere in a name, so its dot goes. */
export const PROGRAM_DOT = /\.(?=(?:exe|bat|cmd|com|scr|pif|vbs|vbe|wsf|wsh|msi|dll|sys))/giu;

/** The marks a UTF-16 text starts with: it is full of zero bytes and still a text. */
export const UTF16_MARKS: readonly Buffer[] = [
  Buffer.from([0xff, 0xfe]),
  Buffer.from([0xfe, 0xff]),
];

// invariant(security): code points kept of an output's base name; with its extension it stays under 255
export const MAX_OUTPUT_BASE_CHARS = 120;
// invariant(security): shape bounds of one internal request; the registry limits are far below them
export const MAX_REQUEST_SOURCES = 200;
// invariant(security): shape bound of one internal request, far above the registry limit
export const MAX_REQUEST_TEXTS = 10;
export const MAX_REQUEST_TEXT_CHARS = 2_000_000;
// invariant(security): shape bound of one internal request, far above the registry limit
export const MAX_REQUEST_FORMATS = 16;
export const MAX_REQUEST_ID_CHARS = 128;
export const MAX_REQUEST_NAME_CHARS = 255;
// invariant(protocol): how much of a file is looked at to tell text from binary
export const TEXT_SNIFF_BYTES = 8192;
