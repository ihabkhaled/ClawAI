import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

/** Model-written files (today's ten formats) and export of existing text. */
export const CREATE_CAPABILITIES: readonly FileCapability[] = [
  {
    inputs: [
      FileInputFamily.NONE,
      FileInputFamily.TEXT,
      FileInputFamily.DOCUMENT,
      FileInputFamily.SPREADSHEET,
      FileInputFamily.PRESENTATION,
      FileInputFamily.PDF,
      FileInputFamily.DATA,
      FileInputFamily.IMAGE,
      FileInputFamily.AUDIO,
      FileInputFamily.VIDEO,
      FileInputFamily.SUBTITLE,
      FileInputFamily.ARCHIVE,
      FileInputFamily.LINK,
      FileInputFamily.PLATFORM_LINK,
    ],
    action: FileAction.CREATE,
    outputs: [
      FileFormat.TXT,
      FileFormat.MD,
      FileFormat.HTML,
      FileFormat.PDF,
      FileFormat.DOCX,
      FileFormat.XLSX,
      FileFormat.PPTX,
      FileFormat.CSV,
      FileFormat.JSON,
      FileFormat.ZIP,
    ],
    engine: FileEngineId.CREATE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_GENERATION,
    slice: 'S13',
  },
  {
    inputs: [FileInputFamily.TEXT],
    action: FileAction.CONVERT,
    outputs: [FileFormat.TXT, FileFormat.MD, FileFormat.HTML, FileFormat.PDF, FileFormat.DOCX],
    engine: FileEngineId.CREATE,
    owner: FileOwnerService.FILE_GENERATION,
    planGate: FilePlanGate.FILE_TRANSFORM,
    slice: 'S13',
  },
];
