import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

/**
 * Reading scans and photos. PDF out is a searchable PDF; XLSX and CSV are a read table. The PDF and
 * image rows come first, so a scan (`pdf` to `txt`) is asked for with `engine: ocr`.
 */
export const OCR_CAPABILITIES: readonly FileCapability[] = workerRows([FileAction.CONVERT], {
  engine: FileEngineId.OCR,
  sources: [
    FileFormat.PNG,
    FileFormat.JPG,
    FileFormat.WEBP,
    FileFormat.GIF,
    FileFormat.TIFF,
    FileFormat.HEIC,
    FileFormat.PDF,
  ],
  outputs: [
    FileFormat.TXT,
    FileFormat.MD,
    FileFormat.DOCX,
    FileFormat.PDF,
    FileFormat.XLSX,
    FileFormat.CSV,
  ],
  ops: [FileOpType.PAGES, FileOpType.MERGE, FileOpType.METADATA],
  slice: 'S25',
});
