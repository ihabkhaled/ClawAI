import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

/** Diagrams and charts from a spec. */
export const VISUALS_CAPABILITIES: readonly FileCapability[] = [
  {
    inputs: [
      FileInputFamily.NONE,
      FileInputFamily.TEXT,
      FileInputFamily.DATA,
      FileInputFamily.SPREADSHEET,
    ],
    action: FileAction.CREATE,
    outputs: [FileFormat.PNG, FileFormat.SVG, FileFormat.PDF],
    engine: FileEngineId.VISUALS,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_GENERATION,
    slice: 'S21',
  },
];
