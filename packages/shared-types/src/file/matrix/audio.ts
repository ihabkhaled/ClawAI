import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const SOUND = [
  FileFormat.MP3,
  FileFormat.WAV,
  FileFormat.M4A,
  FileFormat.OGG,
  FileFormat.OPUS,
  FileFormat.FLAC,
];

/** Short audio: convert, extract, trim, merge, volume, speed; and subtitles from timed text. */
export const AUDIO_CAPABILITIES: readonly FileCapability[] = [
  ...workerRows([FileAction.CONVERT, FileAction.EDIT], {
    engine: FileEngineId.AUDIO,
    sources: [
      ...SOUND,
      FileFormat.AAC,
      ...[FileFormat.MP4, FileFormat.MOV, FileFormat.WEBM, FileFormat.MKV],
      ...[FileFormat.AVI, FileFormat.MPG, FileFormat.OGV],
    ],
    outputs: SOUND,
    ops: [
      FileOpType.TRIM,
      FileOpType.MERGE,
      FileOpType.VOLUME,
      FileOpType.SPEED,
      FileOpType.COMPRESS,
      FileOpType.METADATA,
    ],
    slice: 'S17',
  }),
  ...workerRows([FileAction.CONVERT], {
    engine: FileEngineId.AUDIO,
    sources: [FileFormat.TXT, FileFormat.JSON, FileFormat.SRT, FileFormat.VTT],
    outputs: [FileFormat.SRT, FileFormat.VTT],
    ops: [],
    slice: 'S17',
  }),
  ...workerRows([FileAction.CONVERT], {
    engine: FileEngineId.AUDIO,
    sources: [FileFormat.JSON, FileFormat.SRT, FileFormat.VTT],
    outputs: [FileFormat.TXT],
    ops: [],
    slice: 'S17',
  }),
];
