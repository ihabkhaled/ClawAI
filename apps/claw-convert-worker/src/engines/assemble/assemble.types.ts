import type { assembleSettings, AssembleSpec, SettingValuesOf } from '@claw/shared-convert';
import type { FileJob, FileJobInput } from '@claw/shared-types';

import type { VideoSource } from '../video/types/video.types';
import type { CaptionScript } from './assemble.enums';

export type AssembleSettingValues = SettingValuesOf<typeof assembleSettings>;

export type Frame = { width: number; height: number };

export type SpecAsset = { input: FileJobInput; index: number };

export type ReadSpec = { spec: AssembleSpec; assets: ReadonlyMap<string, SpecAsset> };

export type PlannedClip = {
  assetId: string;
  source: VideoSource;
  startSec: number;
  seconds: number;
  keepSound: boolean;
};

export type SoundSource = { assetId: string; path: string; durationSec: number };

export type AssemblePlan = {
  spec: AssembleSpec;
  frame: Frame;
  clips: readonly PlannedClip[];
  voice: SoundSource | null;
  music: SoundSource | null;
  totalSec: number;
  /** `FileJobInfo.notes` codes the reply will carry. */
  notes: Set<string>;
};

export type PartGraphInput = {
  frame: Frame;
  fps: number;
  seconds: number;
  fadeSec: number;
  clip: PlannedClip;
};

export type AudioGraphInput = {
  hasClipSound: boolean;
  /** Input positions of the voice and the music in the final command. */
  voiceInput: number | null;
  musicInput: number | null;
  totalSec: number;
  fadeSec: number;
  musicPercent: number;
  duckRatio: number;
  loudnessLufs: number;
};

export type FinalGraphInput = AudioGraphInput & { partCount: number; hasCaptions: boolean };

export type CaptionCue = {
  startMs: number;
  endMs: number;
  script: CaptionScript;
  lines: readonly string[];
};

export type ScriptStyle = {
  font: string;
  /** libass sizes a font by its line height; tall-lined scripts are enlarged to match the rest. */
  fontScale: number;
  isRightToLeft: boolean;
  /** Written without spaces between words: a line may break between any two words. */
  isUnspaced: boolean;
  /** Language the word breaker follows. */
  wordLocale: string;
  /** The most graphemes of one line. */
  limits: { portrait: number; landscape: number };
};

export type CaptionLayout = {
  fontShare: number;
  marginLeftShare: number;
  marginRightShare: number;
  marginBottomShare: number;
};

export type CaptionToken = { text: string; hasSpaceBefore: boolean };

/** Gives each program only the time the whole job has left, so several steps never add up to more. */
export type JobClock = () => FileJob;
