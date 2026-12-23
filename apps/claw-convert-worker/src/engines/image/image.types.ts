import type { imageEngineSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileFormat, FileJob, FileJobLimits, FileLossNote, FileOp } from '@claw/shared-types';

import type { runTool } from '../../core/process/run-tool.utility';

export type ImageSettingValues = SettingValuesOf<typeof imageEngineSettings>;

export type ToolRunner = typeof runTool;

export type ImageContext = {
  job: FileJob;
  limits: FileJobLimits;
  settings: ImageSettingValues;
  run: ToolRunner;
};

export type Size = { width: number; height: number };

export type FrameSize = Size & { frames: number };

/** A decoded-and-checked picture: a buffer sharp may safely read. */
export type ImageSource = FrameSize & {
  data: Buffer;
  /** What the bytes are, whatever the file was called. */
  format: FileFormat;
  /** At least one pixel is see-through; an alpha channel that is never used does not count. */
  hasAlpha: boolean;
  isCmyk: boolean;
  /** The decoder already turned the pixels: an orientation tag it left behind is stale. */
  isTurned: boolean;
  /** Frames the decoder could not read (animated PNG). */
  hasLostFrames: boolean;
  metadata: readonly MetadataKind[];
  xmp?: string;
};

export type MetadataKind = 'exif' | 'xmp' | 'iptc';

export type PictureOp = Extract<FileOp, { type: 'resize' | 'crop' | 'rotate' | 'watermark' }>;

export type EncodeRequest = {
  format: FileFormat;
  quality: number;
  keepMetadata: boolean;
  /** The container carries no colour profile, so the pixels themselves become sRGB. */
  asSrgb?: boolean;
  targetBytes?: number;
};

export type Encoded = { data: Buffer; lossNotes: FileLossNote[] };

export type PdfPage = { data: Buffer; isJpeg: boolean; width: number; height: number };
