import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

/** One template and one table, in either order. Filling a PDF form is the PDF engine's row. */
export const MAIL_MERGE_CAPABILITIES: readonly FileCapability[] = workerRows(
  [FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT],
  {
    engine: FileEngineId.MAIL_MERGE,
    sources: [
      FileFormat.DOCX,
      FileFormat.TXT,
      FileFormat.MD,
      FileFormat.HTML,
      FileFormat.CSV,
      FileFormat.TSV,
      FileFormat.XLSX,
      FileFormat.JSON,
    ],
    outputs: [FileFormat.DOCX, FileFormat.TXT, FileFormat.MD, FileFormat.HTML, FileFormat.ZIP],
    ops: [FileOpType.MAIL_MERGE, FileOpType.MERGE, FileOpType.SHEETS],
    requiresOp: FileOpType.MAIL_MERGE,
    slice: 'S27',
  },
);
