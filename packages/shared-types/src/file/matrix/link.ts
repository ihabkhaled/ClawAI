import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

/** Link bytes. Platform media sits behind an admin switch (on by default) and a rights confirmation. */
export const LINK_CAPABILITIES: readonly FileCapability[] = [
  {
    inputs: [FileInputFamily.LINK],
    action: FileAction.FETCH,
    outputs: [
      FileFormat.TXT,
      FileFormat.MD,
      FileFormat.HTML,
      FileFormat.PDF,
      FileFormat.DOCX,
      FileFormat.DOC,
      FileFormat.ODT,
      FileFormat.RTF,
      FileFormat.EPUB,
      FileFormat.XLSX,
      FileFormat.XLS,
      FileFormat.ODS,
      FileFormat.PPTX,
      FileFormat.PPT,
      FileFormat.ODP,
      FileFormat.CSV,
      FileFormat.TSV,
      FileFormat.JSON,
      FileFormat.XML,
      FileFormat.PNG,
      FileFormat.JPG,
      FileFormat.WEBP,
      FileFormat.GIF,
      FileFormat.SVG,
      FileFormat.MP3,
      FileFormat.WAV,
      FileFormat.M4A,
      FileFormat.OGG,
      FileFormat.FLAC,
      FileFormat.MP4,
      FileFormat.WEBM,
      FileFormat.MOV,
      FileFormat.SRT,
      FileFormat.VTT,
      FileFormat.ZIP,
      FileFormat.SEVEN_Z,
      FileFormat.TAR,
      FileFormat.TAR_GZ,
      FileFormat.GZ,
      FileFormat.RAR,
    ],
    engine: FileEngineId.LINK,
    owner: FileOwnerService.FILE,
    planGate: FilePlanGate.LINK_FETCH,
    slice: 'S22',
  },
  {
    inputs: [FileInputFamily.PLATFORM_LINK],
    action: FileAction.FETCH,
    outputs: [FileFormat.MP3, FileFormat.M4A, FileFormat.MP4],
    engine: FileEngineId.LINK,
    owner: FileOwnerService.FILE,
    planGate: FilePlanGate.PLATFORM_MEDIA,
    slice: 'S22',
  },
  {
    inputs: [FileInputFamily.PLATFORM_LINK],
    action: FileAction.CONVERT,
    outputs: [FileFormat.MP3, FileFormat.M4A, FileFormat.MP4],
    engine: FileEngineId.LINK,
    owner: FileOwnerService.FILE,
    planGate: FilePlanGate.PLATFORM_MEDIA,
    slice: 'S22',
  },
];
