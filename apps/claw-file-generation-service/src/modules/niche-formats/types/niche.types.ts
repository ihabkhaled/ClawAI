import type { FileErrorCode, FileErrorParams, FileFormat, FileLossNote } from '@claw/shared-types';
import type { z } from 'zod';
import type { Element } from '@xmldom/xmldom';

import type { DocumentBlock } from '../../file-generation/types/markdown-document.types';
import type { NicheNote, StlBodyKind } from '../enums/niche.enums';
import type {
  calendarSpecSchema,
  contactsSpecSchema,
  texSpecSchema,
} from '../schemas/niche-spec.schemas';
import type { nicheFormatSettings } from '../settings/niche-formats.settings';

type NicheDefinitions = (typeof nicheFormatSettings)['settings'];

export type NicheSettingValues = {
  [Name in keyof NicheDefinitions]: NicheDefinitions[Name]['default'];
};

export type NicheBuild = {
  bytes: Buffer;
  notes?: readonly NicheNote[];
  /** The zones named by the `timeZoneUsed` note. */
  timeZones?: readonly string[];
  lossNotes?: readonly FileLossNote[];
};

/** One build, as sent to the worker thread. */
export type NicheRequest = {
  input: FileFormat;
  output: FileFormat;
  /** A JSON spec, text, or an already scanned file. */
  bytes: Uint8Array;
  values: NicheSettingValues;
};

export type NicheResult =
  | {
      ok: true;
      bytes: Uint8Array;
      notes: readonly NicheNote[];
      timeZones?: readonly string[];
      lossNotes: readonly FileLossNote[];
    }
  | { ok: false; errorCode: FileErrorCode; errorParams: FileErrorParams };

export type Cue = { startMs: number; endMs: number; text: string };

export type ShiftedCues = { cues: Cue[]; clamped: boolean };

export type ZipPart = { path: string; content: string; store?: boolean };

export type ZipReader = {
  has(path: string): boolean;
  paths: readonly string[];
  /** Decoded text of one part, counted against the unpacked budget. */
  text(path: string): Promise<string>;
};

export type ZipBounds = { maxEntries: number; maxUnpackedBytes: number };

export type ContentLine = { name: string; params: string; value: string };

export type ZoneTransition = { atMs: number; fromMinutes: number; toMinutes: number };

export type Vec3 = readonly [number, number, number];

export type Triangle = readonly [Vec3, Vec3, Vec3];

export type BoxCut = { at: Vec3; size: Vec3; cut: boolean };

export type StlBody =
  | { kind: StlBodyKind.SOLID; boxes: BoxCut[] }
  | { kind: StlBodyKind.CYLINDER; at: Vec3; radius: number; height: number }
  | {
      kind: StlBodyKind.TUBE;
      at: Vec3;
      radius: number;
      innerRadius: number;
      height: number;
    };

export type VoxelGrid = {
  axes: readonly [number[], number[], number[]];
  size: readonly [number, number, number];
  filled: Uint8Array;
};

/** A heading a chapter starts at, and its line in the source. */
export type ChapterHeading = { level: number; line: number; title: string };

export type BookChapter = { title: string; markdown: string };

export type Book = { title: string; language: string; author?: string; chapters: BookChapter[] };

/** What an ODT or RTF writer lays out. */
export type TextDocument = {
  rtl: boolean;
  blocks: DocumentBlock[];
  /** Whether paragraphs stand apart; lines of plain text do not. */
  isSpaced: boolean;
};

/** Where an RTF block stands: its indent in twips, and the marker its first line carries. */
export type RtfPlace = { rtl: boolean; spaceAfter: number; indent: number; marker: string };

/** One step inside a list item or quote keeps the block's place in it. */
export type OdtPlace = { rtl: boolean; paragraph: string; inList: boolean };

/** State of one RTF `{...}` group: hidden text, and how many characters stand in for one `\uN`. */
export type RtfGroup = { skipped: boolean; fallbackChars: number };

export type TextRule = {
  before?: (element: Element) => string;
  after: (element: Element) => string;
  /** Whether line breaks and runs of spaces in the source are only its layout, as in XHTML. */
  collapses?: boolean;
};

export type SpecBuilder = (
  source: string,
  values: NicheSettingValues,
) => NicheBuild | Promise<NicheBuild>;

export type NicheSwitch = Extract<keyof NicheSettingValues, `${string}Enabled`>;

export type Contact = z.infer<typeof contactsSpecSchema>['contacts'][number];

export type CalendarEvent = z.infer<typeof calendarSpecSchema>['events'][number];

export type TexSpec = z.infer<typeof texSpecSchema>;
