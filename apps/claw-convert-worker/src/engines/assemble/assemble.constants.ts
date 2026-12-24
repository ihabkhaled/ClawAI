import { FileFormat } from '@claw/shared-types';

export const ASSEMBLE_OUTPUT: FileFormat = FileFormat.MP4;

/** Sound files a voice-over or music may be. */
export const SOUND_INPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP3,
  FileFormat.WAV,
  FileFormat.M4A,
  FileFormat.OGG,
  FileFormat.OPUS,
  FileFormat.FLAC,
]);

/** The caption file is written beside the job's files; ffmpeg runs there, so the filter needs no path. */
export const CAPTION_FILE = 'captions.ass';
export const PART_STEM = 'part';
export const FINAL_STEM = 'assembled';

// invariant(math): the one sample rate of every clip's sound, so joining needs no guessing
export const AUDIO_RATE = 48_000;

/** Every sound input, whatever it was, is made the same: this rate, two channels. */
export const STEREO = `aresample=${String(AUDIO_RATE)},aformat=channel_layouts=stereo`;
// invariant(math): the true-peak ceiling of broadcast loudness (EBU R128) and a loudness range platforms accept
export const LOUDNESS_TRUE_PEAK = '-1.5';
export const LOUDNESS_RANGE = '11';
// invariant(math): linear level (about minus 26 dB) at which speech is loud enough to push the bed down
export const DUCK_THRESHOLD = '0.05';
// invariant(math): the bed drops within a fiftieth of a second and comes back over under half a second, so words are never lost
export const DUCK_ATTACK_MS = 20;
// invariant(math): the second half of the shape above, the bed returns in under half a second
export const DUCK_RELEASE_MS = 400;
// invariant(math): a clip shorter than this is a glitch, not a scene
export const MIN_CLIP_SECONDS = 0.5;
// invariant(math): each clip is written this much sharper than the final file, so two encodes read as one
export const PART_CRF_LEAD = 4;
// invariant(math): sharpest value libx264 takes in the intermediate files
export const MIN_PART_CRF = 10;
export const PART_AUDIO_KBPS = 192;
export const FINAL_AUDIO_KBPS = 160;
// invariant(math): 16:9 gives the long side of the picture
export const WIDE_RATIO = 16 / 9;
