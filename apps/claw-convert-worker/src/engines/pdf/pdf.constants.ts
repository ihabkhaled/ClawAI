import { FileFormat, FileOpType } from '@claw/shared-types';
import { degrees } from 'pdf-lib';

/** Ops the engine runs on a PDF and answers with a PDF. */
export const PDF_OPS: readonly FileOpType[] = [
  FileOpType.PAGES,
  FileOpType.REORDER,
  FileOpType.SPLIT,
  FileOpType.ROTATE,
  FileOpType.MERGE,
  FileOpType.PASSWORD,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
  FileOpType.MAIL_MERGE,
  FileOpType.PAGE_NUMBERS,
  FileOpType.WATERMARK,
];
/** Ops that may come before a render or a text extraction. */
export const PDF_EXPORT_OPS: readonly FileOpType[] = [
  FileOpType.PAGES,
  FileOpType.REORDER,
  FileOpType.ROTATE,
  FileOpType.MERGE,
  FileOpType.PASSWORD,
  FileOpType.PAGE_NUMBERS,
  FileOpType.WATERMARK,
];
export const PDF_EXPORT_FORMATS: readonly FileFormat[] = [
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.TXT,
];
export const FORM_DATA_FORMATS: readonly FileFormat[] = [FileFormat.JSON, FileFormat.CSV];
export const ROTATIONS: readonly number[] = [90, 180, 270];

// invariant(wire): the longest password AES-256 PDF encryption takes, in UTF-8 bytes
export const MAX_PASSWORD_BYTES = 127;
// invariant(security): bytes of the random owner password nobody ever learns
export const OWNER_PASSWORD_BYTES = 32;
// invariant(math): PDF user space is 72 units to the inch
export const POINTS_PER_INCH = 72;
// invariant(wire): qpdf --requires-password answers 0 for "a password is needed"
export const QPDF_NEEDS_PASSWORD = 0;
// invariant(wire): and 3 for "encrypted, but opens with an empty password"
export const QPDF_OPENS_WITH_EMPTY_PASSWORD = 3;
export const QPDF_OWNER_PASSWORD_LINE = 'Supplied password is owner password';
/** A line of `--show-encryption` that names something the file's owner forbade. */
export const QPDF_RESTRICTION_PATTERN = /^(?!extract for accessibility).*: not allowed/mu;

/** Every action dictionary of these types is emptied. */
export const BANNED_ACTIONS: readonly string[] = [
  'JavaScript',
  'Launch',
  'SubmitForm',
  'ImportData',
  'Rendition',
  'RichMediaExecute',
  'Movie',
  'Sound',
  'GoToR',
  'GoToE',
  'GoToDp',
  'GoTo3DView',
];
export const BANNED_ANNOTATIONS: readonly string[] = [
  'FileAttachment',
  'RichMedia',
  'Movie',
  'Sound',
  'Screen',
  '3D',
];
export const SAFE_URI_PATTERN = /^(?:https?:|mailto:)/iu;

/** Ops that act on pages, one after the other. The rest apply around them. */
export const PAGE_STEPS: readonly FileOpType[] = [
  FileOpType.PAGES,
  FileOpType.REORDER,
  FileOpType.ROTATE,
  FileOpType.SPLIT,
  FileOpType.MAIL_MERGE,
  FileOpType.PAGE_NUMBERS,
  FileOpType.WATERMARK,
];
export const TRUE_WORDS: readonly string[] = ['true', 'yes', 'on', '1', 'x', 'checked'];
export const FALSE_WORDS: readonly string[] = ['false', 'no', 'off', '0', ''];

// invariant(math): pixels per point of words drawn as a picture; enough for a clean print
export const DRAWN_PIXELS_PER_POINT = 4;
/** Pango falls back from this to the Noto font that has the script. */
export const DRAWN_FONT = 'Noto Sans';
// invariant(math): the look of a page number: its size and its distance from the lower edge, in points
export const PAGE_NUMBER = { SIZE: 10, MARGIN: 24 } as const;
// invariant(security): largest first page number; anything above is not a page number
export const MAX_PAGE_NUMBER = 1_000_000;
// invariant(math): how much of the page diagonal and of the page height a watermark takes at most
export const WATERMARK_SHARE = { LENGTH: 0.75, HEIGHT: 0.2 } as const;
// invariant(math): text sizes tried in a form field, in points, and the room left inside its border
export const FIELD_SIZES: readonly number[] = [12, 10, 8, 6, 5];
export const FIELD_PADDING = 2;
/** Neither turned nor slanted. */
export const STRAIGHT = { rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0) } as const;
export const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
/** The PDF name of a JPEG stream. */
export const JPEG_FILTER = 'DCTDecode';
/** What every JPEG starts with. */
export const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
