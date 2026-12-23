import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

/** PDF operations. MAIL_MERGE fills a form with the values of a JSON or CSV input. */
export const PDF_CAPABILITIES: readonly FileCapability[] = [
  ...workerRows([FileAction.EDIT], {
    engine: FileEngineId.PDF,
    sources: [FileFormat.PDF],
    outputs: [FileFormat.PDF],
    ops: [
      FileOpType.PAGES,
      FileOpType.REORDER,
      FileOpType.SPLIT,
      FileOpType.ROTATE,
      FileOpType.MERGE,
      FileOpType.PASSWORD,
      FileOpType.COMPRESS,
      FileOpType.METADATA,
      FileOpType.MAIL_MERGE,
      FileOpType.PAGE_NUMBERS,
      FileOpType.WATERMARK,
    ],
    slice: 'S19',
  }),
  ...workerRows([FileAction.CONVERT, FileAction.EDIT], {
    engine: FileEngineId.PDF,
    sources: [FileFormat.PDF],
    outputs: [FileFormat.PNG, FileFormat.JPG, FileFormat.TXT],
    ops: [
      FileOpType.PAGES,
      FileOpType.REORDER,
      FileOpType.ROTATE,
      FileOpType.MERGE,
      FileOpType.PASSWORD,
      FileOpType.PAGE_NUMBERS,
      FileOpType.WATERMARK,
    ],
    slice: 'S19',
  }),
];
