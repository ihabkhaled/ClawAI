import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

/** Niche text formats. Subtitle files are converted by the audio engine's rows. */
export const NICHE_CAPABILITIES: readonly FileCapability[] = [
  {
    inputs: [
      FileInputFamily.NONE,
      FileInputFamily.TEXT,
      FileInputFamily.DOCUMENT,
      FileInputFamily.SPREADSHEET,
      FileInputFamily.DATA,
    ],
    action: FileAction.CREATE,
    outputs: [
      FileFormat.ICS,
      FileFormat.VCF,
      FileFormat.SRT,
      FileFormat.VTT,
      FileFormat.IPYNB,
      FileFormat.TEX,
      FileFormat.EPUB,
      FileFormat.STL,
      FileFormat.ODT,
      FileFormat.RTF,
    ],
    engine: FileEngineId.NICHE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_GENERATION,
    slice: 'S20',
  },
  {
    inputs: [FileInputFamily.TEXT],
    sources: [FileFormat.TXT, FileFormat.MD],
    action: FileAction.CONVERT,
    outputs: [FileFormat.EPUB, FileFormat.ODT, FileFormat.RTF],
    ops: [],
    engine: FileEngineId.NICHE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_TRANSFORM,
    slice: 'S20',
  },
  {
    inputs: [FileInputFamily.DOCUMENT],
    sources: [FileFormat.DOCX, FileFormat.ODT, FileFormat.RTF, FileFormat.EPUB],
    action: FileAction.CONVERT,
    outputs: [FileFormat.TXT],
    ops: [],
    engine: FileEngineId.NICHE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_TRANSFORM,
    slice: 'S20',
  },
];
