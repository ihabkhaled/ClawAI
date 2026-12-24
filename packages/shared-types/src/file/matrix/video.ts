import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const CONTAINERS = [FileFormat.MP4, FileFormat.WEBM, FileFormat.MOV, FileFormat.MKV];
/** Old clips are read, never written. */
const OLD_VIDEO = [FileFormat.AVI, FileFormat.MPG, FileFormat.OGV];
const ACTIONS = [FileAction.CONVERT, FileAction.EDIT];

/** Short, small video only. Sound out of a video is the audio engine's row. */
export const VIDEO_CAPABILITIES: readonly FileCapability[] = [
  ...workerRows(ACTIONS, {
    engine: FileEngineId.VIDEO,
    sources: [...CONTAINERS, ...OLD_VIDEO, FileFormat.GIF],
    outputs: [
      ...CONTAINERS,
      FileFormat.GIF,
      FileFormat.PNG,
      FileFormat.JPG,
      FileFormat.SRT,
      FileFormat.VTT,
    ],
    ops: [
      FileOpType.TRIM,
      FileOpType.SPLIT,
      FileOpType.MERGE,
      FileOpType.RESIZE,
      FileOpType.CROP,
      FileOpType.ROTATE,
      FileOpType.MUTE,
      FileOpType.SPEED,
      FileOpType.VOLUME,
      FileOpType.COMPRESS,
      FileOpType.FRAMES,
      FileOpType.METADATA,
    ],
    slice: 'S18',
  }),
  // Pictures, with an optional sound file beside them, as one slideshow.
  ...workerRows([FileAction.CREATE, ...ACTIONS], {
    engine: FileEngineId.VIDEO,
    sources: [FileFormat.PNG, FileFormat.JPG, FileFormat.WEBP, FileFormat.TIFF],
    outputs: CONTAINERS,
    ops: [FileOpType.MERGE, FileOpType.TRIM, FileOpType.RESIZE, FileOpType.METADATA],
    slice: 'S18',
  }),
];
