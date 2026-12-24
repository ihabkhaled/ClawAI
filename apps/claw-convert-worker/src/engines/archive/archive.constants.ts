import { FileFormat } from '@claw/shared-types';

export const ARCHIVE_INPUT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
  FileFormat.TAR,
  FileFormat.TAR_GZ,
  FileFormat.GZ,
  FileFormat.RAR,
]);

/** Documents that are ZIP files inside; opened only when entries are named (ENTRIES op). */
export const ZIP_CONTAINER_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.DOCX,
  FileFormat.XLSX,
  FileFormat.PPTX,
  FileFormat.ODT,
  FileFormat.ODS,
  FileFormat.ODP,
  FileFormat.EPUB,
]);

/** RAR is open-only, gz is not an approved output. */
export const ARCHIVE_OUTPUT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
  FileFormat.TAR,
  FileFormat.TAR_GZ,
]);

// invariant(wire): the first bytes of the two formats that are handed to bsdtar
export const SEVEN_ZIP_MAGIC = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
export const RAR_MAGIC = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]);
// invariant(wire): the byte after the magic of a RAR 5, and where the first block of each kind starts
export const RAR5_MARK = 1;
export const RAR4_START = 7;
export const RAR5_START = 8;
// invariant(wire): block types: a file, the end, and the RAR 5 block that hides the whole list
export const RAR4_FILE_BLOCK = 0x74;
export const RAR4_END_BLOCK = 0x7b;
export const RAR5_FILE_BLOCK = 2;
export const RAR5_END_BLOCK = 5;
export const RAR5_HIDDEN_LIST = 4;
// invariant(wire): RAR 5 extra records: encrypted, and "this is another file" with its kinds
export const RAR5_ENCRYPTION_RECORD = 1;
export const RAR5_REDIRECTION_RECORD = 5;
export const RAR5_SYMLINKS: ReadonlySet<number> = new Set([1, 2]);
export const RAR5_FILE_COPY = 5;
// invariant(security): a RAR block header longer than this is not an honest one
export const RAR_HEADER_BYTES = 65_536;
// invariant(security): blocks that are not files (comments, recovery data) allowed beside them
export const RAR_EXTRA_BLOCKS = 1000;
export const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);
// invariant(wire): "ustar" at byte 257 marks a tar header block
export const TAR_MAGIC = 'ustar';
export const TAR_MAGIC_OFFSET = 257;
// invariant(wire): a tar header block, and the octal sum of its bytes that every tar has
export const TAR_HEADER_BYTES = 512;
export const TAR_SUM_OFFSET = 148;
export const TAR_SUM_BYTES = 8;
// invariant(wire): a header, a pax header pair and padding per tar entry
export const TAR_ENTRY_OVERHEAD_BYTES = 2048;
// invariant(wire): end-of-archive blocks and record padding of a tar
export const TAR_TRAILER_BYTES = 10_240;

// invariant(security): below this unpacked size a high ratio is harmless (logs, empty sheets)
export const RATIO_CHECK_FLOOR_BYTES = 10 * 1024 * 1024;
// invariant(security): a longer path opens on no system (Linux PATH_MAX); thousands of folders are a bomb
export const MAX_NAME_BYTES = 4096;
// invariant(security): a path segment every filesystem can hold
export const MAX_SEGMENT_BYTES = 200;
// invariant(wire): Unix file type bits kept in a ZIP entry's external attributes
export const UNIX_TYPE_MASK = 0o170000;
export const UNIX_TYPE_LINK = 0o120000;
export const UNIX_TYPE_FILE = 0o100000;
export const UNIX_TYPE_DIRECTORY = 0o040000;
/** Every written entry is a plain readable file: no links, devices, owners or execute bits. */
export const OUTPUT_FILE_MODE = 0o644;
// invariant(wire): ZIP general purpose bits and the Info-ZIP Unicode path extra field
export const ZIP_FLAG_ENCRYPTED = 0x1;
export const ZIP_FLAG_UTF8 = 0x800;
export const ZIP_UNICODE_PATH_FIELD = 0x7075;
// invariant(wire): stored and deflated, the two ZIP methods read without 7-Zip
export const ZIP_PLAIN_METHODS: ReadonlySet<number> = new Set([0, 8]);

export const COMPRESSION_LEVEL_LOW = 1;
export const COMPRESSION_LEVEL_DEFAULT = 6;
export const COMPRESSION_LEVEL_HIGH = 9;

// Legacy entry names and safe output names.
export const DOS_WESTERN = 'cp437';
export const HIGH = 0x80;
export const DOUBLE_BYTE_DETECTED = new Map<string, string>([
  ['EUC-KR', 'cp949'],
  ['GB18030', 'gb18030'],
  ['Big5', 'cp950'],
  ['EUC-JP', 'euc-jp'],
]);
export const KANA = /[\u3040-\u30FF]/u;
// invariant(math): this many double-byte characters in a row, this many of them kana, are no accent
export const JAPANESE_RUN = 3;
export const JAPANESE_RUN_KANA = 2;
export const REPLACEMENT = '\uFFFD';
export const CONTROL_OR_BIDI = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
export const FORBIDDEN = /[<>:"|?*]/g;
export const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
export const DRIVE = /^[a-z]:\//i;
// libarchive prints "(null)" when an entry's data is encrypted and only the header is readable.
export const ENCRYPTED_MESSAGE = /encrypt|passphrase|password|bsdtar: \(null\)/i;
export const WRONG_PASSWORD_MESSAGE = /wrong password/i;
export const UNSUPPORTED_MESSAGE = /unsupported|not supported|support unavailable/i;
export const DISK_FULL_MESSAGE = /no space left/i;
export const MEMORY_MESSAGE = /allocate|not enough memory|memory limit/i;

// 7-Zip: the line before the first entry of `l -slt`, one `Name = value` line, the Unix mode in the
// attributes, and the 7z dictionary.
export const LIST_START = '----------';
export const LIST_ASSIGN = ' = ';
export const LIST_MODE = /(?:^| )([-dlbcps])[-rwxsStT]{9}$/u;
// invariant(security): packing needs about ten times this in memory, and the job's memory is capped
export const SEVEN_ZIP_DICTIONARY = '16m';
/** The formats a password can open or protect. */
export const LOCKABLE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
]);
/** `FileJobInfo.notes` code: Windows Explorer opens the old, broken ZIP lock but not AES-256. */
export const ZIP_LOCK_NOTE = 'zipLockNeedsProgram';
// invariant(wire): longest password 7-Zip and WinZip AES agree on
export const MAX_PASSWORD_CHARS = 99;
/** 7-Zip locks a ZIP only with printable ASCII; a 7z takes any character. */
export const ZIP_PASSWORD = /^[\x20-\x7e]+$/;
