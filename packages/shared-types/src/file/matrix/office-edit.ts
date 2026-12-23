import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const row = (format: FileFormat, ops: readonly FileOpType[]): FileCapability[] =>
  workerRows([FileAction.EDIT], {
    engine: FileEngineId.OFFICE_EDIT,
    sources: [format],
    outputs: [format],
    ops,
    slice: 'S24',
  });

/**
 * In-place editing that keeps the design, in the input's own format; and a Word file as an EPUB, read
 * by the same package reader. Listed before
 * the data engine: a cell edit carries a plan and no data op, while filter, sort and the like fall
 * through to `data`.
 */
export const OFFICE_EDIT_CAPABILITIES: readonly FileCapability[] = [
  ...row(FileFormat.DOCX, [FileOpType.METADATA]),
  ...row(FileFormat.XLSX, [FileOpType.METADATA]),
  ...row(FileFormat.PPTX, [FileOpType.PAGES, FileOpType.REORDER, FileOpType.METADATA]),
  ...workerRows([FileAction.CONVERT], {
    engine: FileEngineId.OFFICE_EDIT,
    sources: [FileFormat.DOCX],
    outputs: [FileFormat.EPUB],
    ops: [],
    slice: 'S24',
  }),
];
