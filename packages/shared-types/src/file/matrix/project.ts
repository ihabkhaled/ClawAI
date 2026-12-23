import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

/** Multi-file websites and code projects from a manifest, and edits of a project ZIP. */
export const PROJECT_CAPABILITIES: readonly FileCapability[] = [
  {
    inputs: [FileInputFamily.NONE, FileInputFamily.TEXT],
    action: FileAction.CREATE,
    outputs: [FileFormat.ZIP],
    engine: FileEngineId.PROJECT,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_GENERATION,
    slice: 'S26',
  },
  {
    inputs: [FileInputFamily.ARCHIVE],
    action: FileAction.EDIT,
    outputs: [FileFormat.ZIP],
    engine: FileEngineId.PROJECT,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_TRANSFORM,
    slice: 'S26',
  },
];
