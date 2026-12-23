import type {
  FileFormat,
  FileJob,
  FileJobInput,
  FileLossNote,
  FileOpType,
} from '@claw/shared-types';

import type { OpOf } from '../video/types/video.types';

export type SlideshowSettingValues = {
  slideshowEnabled: boolean;
  secondsPerImage: number;
  audioEnabled: boolean;
  maxImages: number;
  minSecondsPerImage: number;
};

export type SlideshowPlan = {
  merge?: OpOf<FileOpType.MERGE>;
  trim?: OpOf<FileOpType.TRIM>;
  resize?: OpOf<FileOpType.RESIZE>;
  metadata?: OpOf<FileOpType.METADATA>;
};

export type SlideshowContext = {
  job: FileJob;
  plan: SlideshowPlan;
  settings: SlideshowSettingValues;
};

export type SlideshowInput = FileJobInput & { index: number };

export type SlideshowInputs = { pictures: SlideshowInput[]; sound: SlideshowInput | undefined };

/** The part of the attached sound that is used. */
export type Sound = { path: string; format: FileFormat; startSec: number; lengthSec: number };

export type Canvas = { width: number; height: number };

export type PictureInfo = Canvas & { animated: boolean; transparent: boolean };

export type Picture = PictureInfo & { path: string };

export type PreparedPictures = {
  frames: string[];
  lossNotes: FileLossNote[];
};

export type RenderRequest = {
  frames: readonly string[];
  /** Video frames each picture is held for. */
  holds: readonly number[];
  sound: Sound | null;
  lengthSec: number;
  target: string;
};
