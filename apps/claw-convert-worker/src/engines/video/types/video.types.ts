import type { SettingValuesOf, videoEngineSettings } from '@claw/shared-convert';
import type {
  FileFormat,
  FileJob,
  FileJobInput,
  FileJobMiss,
  FileJobOutput,
  FileLossNote,
  FileOp,
  FileOpType,
} from '@claw/shared-types';

export type VideoSettingValues = SettingValuesOf<typeof videoEngineSettings>;

export type OpOf<Type extends FileOpType> = Extract<FileOp, { type: Type }>;

/** The ops of one job, at most one of each. */
export type VideoPlan = {
  trim?: OpOf<FileOpType.TRIM>;
  split?: OpOf<FileOpType.SPLIT>;
  merge?: OpOf<FileOpType.MERGE>;
  resize?: OpOf<FileOpType.RESIZE>;
  crop?: OpOf<FileOpType.CROP>;
  rotate?: OpOf<FileOpType.ROTATE>;
  mute?: OpOf<FileOpType.MUTE>;
  speed?: OpOf<FileOpType.SPEED>;
  volume?: OpOf<FileOpType.VOLUME>;
  compress?: OpOf<FileOpType.COMPRESS>;
  frames?: OpOf<FileOpType.FRAMES>;
  metadata?: OpOf<FileOpType.METADATA>;
};

export type VideoSource = {
  path: string;
  format: FileFormat;
  bytes: number;
  inputIndex: number;
  durationSec: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  subtitleCodecs: readonly string[];
  /** More video or audio tracks than an output keeps. */
  extraStreams: boolean;
  /** Pixels that are not square (DVD, some cameras). `width` is the width as shown. */
  stretched: boolean;
  /** Stored turned, with a note for the player to turn it back. */
  turned: boolean;
  /** High dynamic range: the colours must be brought back to an ordinary screen's. */
  hdr: boolean;
  /** An animated GIF with see-through parts. */
  clear: boolean;
  /** Start of every picture in seconds, in order. */
  pictureTimes: readonly number[];
  /** Where the last picture stops showing: the sound may go on after it. */
  pictureEndSec: number;
};

/** A part of the source in seconds; `end` is never past the source. */
export type Span = { start: number; end: number };

export type VideoContext = {
  job: FileJob;
  plan: VideoPlan;
  settings: VideoSettingValues;
  /** `FileJobInfo.notes` codes the reply will carry: filled while sources are opened. */
  notes: Set<string>;
};

export type Rendered = { output: FileJobOutput; lossNotes: FileLossNote[] };

export type VideoProduct = {
  outputs: FileJobOutput[];
  lossNotes: FileLossNote[];
  missed?: FileJobMiss[];
};

/** A video or picture input with its position among the job's inputs. */
export type Visual = { input: FileJobInput; index: number };

export type SubtitleCue = { startMs: number; endMs: number; text: string };

export type EncodeRequest = {
  source: VideoSource;
  span: Span;
  target: string;
  subtitlePath: string | null;
  /** Video bit rate in kbit/s when compressing to a size. */
  videoKbps: number | null;
  /** Cap on the short side of the picture. */
  shortSide: number;
};

export type PictureShape = Pick<VideoSource, 'width' | 'height'>;

/** What the filters must know about a source picture. */
export type PictureLook = Pick<VideoSource, 'width' | 'height' | 'stretched' | 'hdr' | 'clear'>;

/** What ffprobe reads in the file's own index, before any packet is walked. */
export type MediaFacts = Omit<VideoSource, 'clear' | 'pictureTimes' | 'pictureEndSec'> & {
  /** Stream index of the picture; null when there is none. */
  pictureStream: number | null;
  startSec: number;
};

/** What the packets that are really in the file say. */
export type PacketFacts = Pick<VideoSource, 'pictureTimes' | 'pictureEndSec'> & { endSec: number };

export type OutputExpectation = {
  format: FileFormat;
  /** Null when the length is not predictable (stills, subtitles). */
  durationSec: number | null;
};
