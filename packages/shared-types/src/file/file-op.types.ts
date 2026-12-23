import type {
  FileFilterComparator,
  FileOpType,
  FilePasswordMode,
  FileQuality,
  FileResizeFit,
} from './file-op.enum';

/** 1-based, inclusive. */
export type FilePageRange = { from: number; to: number };

/**
 * One operation: numbers, enums and server handles; the only free values are a filter value, a
 * language tag and the words of a watermark. Columns, sheets and archive entries are 1-based
 * positions in a server-made listing. Every number is bounded by the engine's limits, and the op
 * count by a registry setting.
 */
export type FileOp =
  | { type: FileOpType.PAGES; ranges: FilePageRange[]; drop?: boolean }
  | { type: FileOpType.REORDER; order: number[] }
  | { type: FileOpType.SPLIT; every?: number; byColumn?: number }
  | { type: FileOpType.ROTATE; degrees: 90 | 180 | 270; ranges?: FilePageRange[] }
  /** `order` holds 1-based positions in the intent's `sources`. */
  | { type: FileOpType.MERGE; order?: number[] }
  | { type: FileOpType.TRIM; startSec?: number; endSec?: number }
  | { type: FileOpType.RESIZE; width?: number; height?: number; fit?: FileResizeFit }
  | { type: FileOpType.CROP; x: number; y: number; width: number; height: number }
  | { type: FileOpType.COMPRESS; targetBytes?: number; quality?: FileQuality }
  | { type: FileOpType.VOLUME; gainDb: number }
  | { type: FileOpType.SPEED; factor: number }
  | { type: FileOpType.MUTE }
  | { type: FileOpType.FRAMES; atSec?: number; everySec?: number }
  | { type: FileOpType.ENTRIES; include: number[] }
  | { type: FileOpType.COLUMNS; keep: number[] }
  | { type: FileOpType.SHEETS; keep: number[] }
  | {
      type: FileOpType.FILTER;
      column: number;
      comparator: FileFilterComparator;
      value: string | number;
    }
  | { type: FileOpType.SORT; column: number; descending?: boolean }
  | { type: FileOpType.DEDUPE; columns?: number[] }
  /** BCP-47 tag. */
  | { type: FileOpType.TRANSLATE; targetLanguage: string }
  | { type: FileOpType.COMPARE }
  | { type: FileOpType.MAIL_MERGE }
  /** `passwordRef` is a server handle for a masked secret, never the password itself. */
  | { type: FileOpType.PASSWORD; mode: FilePasswordMode; passwordRef: string }
  /** Location and device metadata are removed unless `keep` is true. */
  | { type: FileOpType.METADATA; keep: boolean }
  /** On every page; the first one gets `start`, 1 unless given. */
  | { type: FileOpType.PAGE_NUMBERS; start?: number }
  /** The user's own words, drawn pale across every page. */
  | { type: FileOpType.WATERMARK; text: string };
