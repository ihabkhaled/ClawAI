import type { archiveSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileJobLimits } from '@claw/shared-types';
import type yauzl from 'yauzl';

import type { ArchiveEntryKind } from './archive.enum';

export type ArchiveEntry = {
  /** Decoded name, `/` separated, already checked for traversal. */
  name: string;
  size: number;
  kind: ArchiveEntryKind;
  encrypted: boolean;
  /** Worker-named copy of the entry's bytes, only when the caller asked for this entry. */
  path?: string;
  sha256?: string;
  crc?: number;
};

/** What is known of an entry's bytes once they were read; `path` only when they were kept. */
export type StagedEntry = { size: number; sha256: string; crc: number; path?: string };

export type ReadContext = {
  limits: FileJobLimits;
  signal: AbortSignal;
  /** A new empty directory of this job; staged entries are numbered files inside it. */
  stagingDir: string;
  maxCompressionRatio: number;
  /** Opens a locked ZIP or 7z; null when the job brought none. */
  password: string | null;
  /** False when entries are only read to be compared: nothing is written for them. */
  keep: boolean;
  /** Whether the entry at this 0-based position (directories not counted) must be staged. */
  wants: (index: number, name: string) => boolean;
  /** Running totals shared by all inputs of one job. */
  totals: { entries: number; bytes: number };
};

export type PackItem = { name: string; path: string; size: number; sha256: string };

export type ArchiveSettingValues = SettingValuesOf<typeof archiveSettings>;

/** `empty`: files without a byte, which cannot be handed back on their own. */
export type SkippedCounts = { links: number; special: number; encrypted: number; empty: number };

/** The files one job takes from its inputs, plus what had to be left out, per input. */
export type Gathered = {
  items: PackItem[];
  skipped: ReadonlyMap<number, SkippedCounts>;
};

export type ArchivePlan = {
  /** 1-based positions named by the ENTRIES op, or null when none was given. */
  entries: ReadonlySet<number> | null;
  merge: boolean;
  /** 0-based input positions in the order they are taken. */
  order: readonly number[];
  level: number;
  targetBytes: number | null;
  /** The password that opens the input, and the one the new archive gets. */
  openWith: string | null;
  lockWith: string | null;
};

/** One file of a `7zz l -slt` listing. */
export type SevenZipItem = {
  name: string;
  size: number;
  crc: number | null;
  kind: ArchiveEntryKind;
  encrypted: boolean;
};

/** What a file inside an archive must be when it is unpacked; `crc` null when nobody recorded it. */
export type PackedFile = { size: number; crc: number | null };

/** One file as the RAR headers describe it. */
export type RarFile = {
  name: string;
  crc: number | null;
  encrypted: boolean;
  /** The file whose bytes this one has: RAR 5 may store equal files once. */
  copyOf: string | null;
};

/** What the extra records of a RAR 5 file say about it. */
export type RarExtras = { encrypted: boolean; copyOf: string | null; isSymlink: boolean };

/** One RAR block: its kind and, for a file, what is said about it. */
export type RarBlock = {
  end: number;
  isLast: boolean;
  file: RarFile | null;
};

/** One file of a ZIP with its decoded name; folders are left out. */
export type ZipMember = { raw: yauzl.Entry; name: string; kind: ArchiveEntryKind };

export type ListedZipEntry = { raw: yauzl.Entry; name: { bytes: Buffer; utf8: boolean } };
