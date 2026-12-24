import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const SOURCES = [
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
  FileFormat.GIF,
  FileFormat.TIFF,
  FileFormat.BMP,
  FileFormat.HEIC,
  FileFormat.SVG,
];
const OPS = [
  FileOpType.RESIZE,
  FileOpType.CROP,
  FileOpType.ROTATE,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
  FileOpType.WATERMARK,
];
const ACTIONS = [FileAction.CONVERT, FileAction.EDIT];

/** Exact image operations; they never reach a generator. ZIP is an icon set for a website. */
export const IMAGE_CAPABILITIES: readonly FileCapability[] = [
  ...workerRows(ACTIONS, {
    engine: FileEngineId.IMAGE,
    sources: SOURCES,
    outputs: [
      FileFormat.PNG,
      FileFormat.JPG,
      FileFormat.WEBP,
      FileFormat.GIF,
      FileFormat.ICO,
      FileFormat.TIFF,
      FileFormat.BMP,
      FileFormat.ZIP,
    ],
    ops: OPS,
    slice: 'S16',
  }),
  ...workerRows(ACTIONS, {
    engine: FileEngineId.IMAGE,
    sources: SOURCES,
    outputs: [FileFormat.PDF],
    ops: [...OPS, FileOpType.MERGE],
    slice: 'S16',
  }),
  // A cleaned copy. A photo is never traced and called a vector.
  ...workerRows(ACTIONS, {
    engine: FileEngineId.IMAGE,
    sources: [FileFormat.SVG],
    outputs: [FileFormat.SVG],
    ops: [FileOpType.METADATA],
    slice: 'S16',
  }),
  // The text is the payload of a QR code, so format alone must never pick this row.
  ...workerRows([FileAction.CREATE, FileAction.CONVERT], {
    engine: FileEngineId.IMAGE,
    sources: [FileFormat.TXT],
    outputs: [FileFormat.PNG, FileFormat.JPG, FileFormat.SVG],
    ops: [FileOpType.RESIZE],
    explicit: true,
    slice: 'S16',
  }),
];
