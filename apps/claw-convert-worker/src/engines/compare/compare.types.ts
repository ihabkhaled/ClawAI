import type { compareSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileFormat } from '@claw/shared-types';

import type { DataSettingValues, Table, TreeValue } from '../data/data.types';
import type { ChangeKind, CompareNote, DiffType, SourceKind } from './compare.enum';

/** Its own values, plus the data engine's: the same readers open the tables being compared. */
export type CompareSettingValues = SettingValuesOf<typeof compareSettings> & {
  data: DataSettingValues;
};

export type TextLine = { text: string; line: number; page?: number };

export type Source =
  | { kind: SourceKind.LINES; format: FileFormat; lines: TextLine[]; notes: CompareNote[] }
  | { kind: SourceKind.TABLES; format: FileFormat; tables: Table[]; notes: CompareNote[] }
  | {
      kind: SourceKind.TREE;
      format: FileFormat;
      tree: TreeValue;
      stringsOnly: boolean;
      notes: CompareNote[];
    };

/** Where a difference is. Numbers are 1-based; `second*` is the position in the second file. */
export type Place = {
  table?: string;
  page?: number;
  line?: number;
  secondLine?: number;
  row?: number;
  secondRow?: number;
  key?: string;
  column?: string;
  path?: string;
};

export type Difference = { kind: ChangeKind; place: Place; before?: string; after?: string };

export type Comparison = { differences: Difference[]; notes: CompareNote[] };

/** How much a report may hold; both are refused with the number, never cut. */
export type ReportBounds = { maxDifferences: number; maxReportChars: number };

export type RowText = (columns: readonly string[], row: readonly string[]) => string;

export type DiffStep = { type: DiffType; first: number; second: number };

export type Hunk = { removed: number[]; inserted: number[] };

export type CompareReport = Comparison & {
  firstFormat: FileFormat;
  secondFormat: FileFormat;
  locale: string;
};

export type CompareWords = {
  title: string;
  firstFile: string;
  secondFile: string;
  noDifferences: string;
  added: string;
  removed: string;
  changed: string;
  change: string;
  where: string;
  before: string;
  after: string;
  page: string;
  line: string;
  row: string;
  column: string;
  table: string;
  key: string;
};

export type CompareTexts = {
  words: CompareWords;
  notes: Record<CompareNote, string>;
  reasons: Record<string, string>;
  settings: { enabled: string; maxDifferences: string; maxLines: string; maxTextBytes: string };
};

export type PackageBounds = { maxEntries: number; maxTextBytes: number };

export type XmlTextCollector = { lines: string[]; open: string[]; odf: boolean };

export type TreeWalk = {
  differences: Difference[];
  notes: Set<CompareNote>;
  loose: boolean;
  maxDifferences: number;
};
