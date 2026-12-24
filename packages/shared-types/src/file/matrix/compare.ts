import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

/** Two versions of a file to one report. The first input is the old side. */
export const COMPARE_CAPABILITIES: readonly FileCapability[] = workerRows(
  [FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT],
  {
    engine: FileEngineId.COMPARE,
    sources: [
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
      FileFormat.PDF,
      FileFormat.DOCX,
      FileFormat.ODT,
      FileFormat.PPTX,
      FileFormat.ODP,
      FileFormat.CSV,
      FileFormat.TSV,
      FileFormat.JSON,
      FileFormat.YAML,
      FileFormat.XML,
      FileFormat.TOML,
      FileFormat.XLSX,
      FileFormat.ODS,
      FileFormat.PARQUET,
    ],
    outputs: [
      FileFormat.TXT,
      FileFormat.MD,
      FileFormat.HTML,
      FileFormat.DOCX,
      FileFormat.CSV,
      FileFormat.JSON,
      FileFormat.XLSX,
    ],
    ops: [FileOpType.COMPARE],
    requiresOp: FileOpType.COMPARE,
    slice: 'S27',
  },
);
