import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';
import { familiesOf } from './worker-row.utility';

/** A model translates the text; the document keeps its format and design. */
export const TRANSLATE_CAPABILITIES: readonly FileCapability[] = [
  FileFormat.DOCX,
  FileFormat.XLSX,
  FileFormat.PPTX,
  FileFormat.SRT,
  FileFormat.VTT,
  FileFormat.TXT,
  FileFormat.MD,
].flatMap((format) =>
  [FileAction.EDIT, FileAction.CONVERT].map((action) => ({
    inputs: familiesOf([format]),
    sources: [format],
    action,
    outputs: [format],
    ops: [FileOpType.TRANSLATE],
    requiresOp: FileOpType.TRANSLATE,
    engine: FileEngineId.TRANSLATE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_TRANSFORM,
    slice: 'S27',
  })),
);
