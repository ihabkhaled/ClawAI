import type { dataEngineSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileErrorCode, FileErrorParams, FileFormat, FileLossNote } from '@claw/shared-types';

import type { RawNumber } from './raw-number';

export type Cell = string | number | boolean | Date | RawNumber | null;

export type TreeValue = Cell | TreeValue[] | { [key: string]: TreeValue };

export type Table = { name: string; columns: string[]; rows: Cell[][] };

/** A source is either tables (sheets, delimited text) or a tree (JSON, YAML, TOML, XML). */
export type Dataset =
  | { kind: 'tables'; tables: Table[]; notes: FileLossNote[] }
  | {
      kind: 'tree';
      tree: TreeValue;
      notes: FileLossNote[];
      stringsOnly: boolean;
      keyOrder?: KeyOrder;
    };

/** Where each key first stands in the file: a JavaScript object moves keys such as `2023` to the front. */
export type KeyOrder = ReadonlyMap<string, number>;

/** What flattening one document needs and reports. */
export type Flattening = { notes: Set<FileLossNote>; keyOrder?: KeyOrder | undefined };

export type DataSettingValues = SettingValuesOf<typeof dataEngineSettings>;

export type DataContext = { values: DataSettingValues; maxEntries: number };

/** One output file to be written: the tables (or the untouched tree) that go into it. */
export type DataDocument = {
  name: string;
  content: { tables: Table[] } | { tree: TreeValue };
};

export type WrittenDocument = { bytes: Buffer; notes: FileLossNote[] };

export type DataWriter = (document: DataDocument, context: DataContext) => Promise<WrittenDocument>;

export type DataReader = (
  bytes: Buffer,
  context: DataContext,
  format: FileFormat,
) => Promise<Dataset>;

export type ZipEntryData = { name: string; bytes: Buffer };

export type DataJobFailure = { errorCode: FileErrorCode; errorParams?: FileErrorParams };

/** `JSON.parse` source access and `JSON.rawJSON` (Node 22.4+), not in the ES2022 lib. */
export type JsonWithRaw = { rawJSON: (text: string) => unknown };

export type JsonReviverContext = { source?: string };
