import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const OUTPUTS = [
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.XLSX,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.SQL,
  FileFormat.PARQUET,
  FileFormat.ODS,
];

/** Data and sheets. A model never retypes rows. XLS and SQL are written or named, never read. */
export const DATA_CAPABILITIES: readonly FileCapability[] = workerRows(
  [FileAction.CONVERT, FileAction.EDIT],
  {
    engine: FileEngineId.DATA,
    sources: [
      FileFormat.CSV,
      FileFormat.TSV,
      FileFormat.JSON,
      FileFormat.YAML,
      FileFormat.XML,
      FileFormat.TOML,
      FileFormat.PARQUET,
      FileFormat.XLSX,
      FileFormat.ODS,
      FileFormat.TXT,
    ],
    outputs: OUTPUTS,
    ops: [
      FileOpType.FILTER,
      FileOpType.SORT,
      FileOpType.DEDUPE,
      FileOpType.COLUMNS,
      FileOpType.SHEETS,
      FileOpType.MERGE,
      FileOpType.SPLIT,
    ],
    slice: 'S14',
  },
);
