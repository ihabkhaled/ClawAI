import { MotionMove, MotionSceneKind, MotionShape } from '@claw/shared-convert';
import { FileFormat } from '@claw/shared-types';

export const PICTURE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
]);

export const CLIP_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP4,
  FileFormat.MOV,
  FileFormat.MKV,
  FileFormat.WEBM,
]);

export const SOUND_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP3,
  FileFormat.WAV,
  FileFormat.M4A,
  FileFormat.OGG,
  FileFormat.OPUS,
  FileFormat.FLAC,
]);

/** Drawn frame by frame, so a chart can grow and a number can count. */
export const ANIMATED_KINDS: ReadonlySet<MotionSceneKind> = new Set([
  MotionSceneKind.Chart,
  MotionSceneKind.Number,
]);

/**
 * The ffmpeg `xfade` names of each movement: our own words, never the spec's. A scene takes the one at its position
 * in the list (scene number modulo its length), so a video of one movement still varies; in right-to-left
 * languages the sideways ones are mirrored (`MIRRORED_TRANSITIONS`).
 */
export const MOVE_TRANSITIONS: ReadonlyMap<MotionMove, readonly string[]> = new Map([
  [MotionMove.Fade, ['fade', 'smoothup', 'circleopen', 'smoothleft']],
  [MotionMove.Slide, ['slideleft', 'slideup', 'smoothleft', 'coverup']],
  [MotionMove.Zoom, ['zoomin', 'circleopen', 'radial', 'squeezeh']],
  [MotionMove.Wipe, ['wipeleft', 'wipeup', 'diagtl', 'wipedown']],
]);

export const MIRRORED_TRANSITIONS: ReadonlyMap<string, string> = new Map([
  ['slideleft', 'slideright'],
  ['smoothleft', 'smoothright'],
  ['wipeleft', 'wiperight'],
  ['diagtl', 'diagtr'],
]);

/** Sides of the picture as `[width ratio, height ratio]`; the spec's height is the short side. */
export const SHAPE_RATIOS: ReadonlyMap<MotionShape, readonly [number, number]> = new Map([
  [MotionShape.Wide, [16, 9] as const],
  [MotionShape.Tall, [9, 16] as const],
  [MotionShape.Square, [1, 1] as const],
]);

export const HEX_COLOUR = /^#[0-9a-f]{6}$/iu;

export const SCENE_STEM = 'scene';
export const FINAL_STEM = 'motion';
export const CAPTION_STEM = 'caption';
export const PART_STEM = 'part';

export const FONT_FAMILY = 'Noto Sans';
export const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;

// invariant(security): a model's spec is untrusted data; it is never a megabyte of anything
export const SPEC_MAX_BYTES = 262_144;
// invariant(security): a drawing that is larger than this is not a scene of ours
export const LAYER_SVG_MAX_BYTES = 1_048_576;
// invariant(security): a drawing may refer to nothing outside itself
export const UNSAFE_SVG =
  /<script|<foreignObject|<!DOCTYPE|<!ENTITY|@import|\bhref\s*=\s*["'](?!#|data:image\/(?:png|jpeg|webp);base64,)|url\(\s*["']?(?!#)/iu;
// invariant(math): a scene shorter than this has no frame worth showing
export const MIN_SCENE_SEC = 0.5;
// invariant(math): a movement into a scene lasts this long, and never more than a third of the scene
export const MOVE_SEC = 0.6;
// invariant(math): the slow picture zoom gains this much over the whole scene
export const KEN_BURNS_GAIN = 0.12;
// invariant(math): density of the vector drawings; a layer is then fitted to its box
export const SVG_DENSITY = 72;
// invariant(security): a denser raster of an uploaded picture would use too much memory
export const SVG_DENSITY_MAX = 1200;
// invariant(math): codec padding makes a voice a little longer than its words
export const VOICE_TOLERANCE_SEC = 1;
// invariant(math): sound is joined at this rate
export const AUDIO_RATE = '48000';
// invariant(math): speech and music are brought to one loudness (EBU R128 for the web)
export const LOUDNESS = 'loudnorm=I=-16:TP=-1.5:LRA=11';
export const MUSIC_FADE_SEC = 1;
// invariant(math): the share of the output a sound track may take, in kbit/s
export const AUDIO_KBPS = 128;
// invariant(math): a picture below this bitrate is mush; the video is then refused
export const MIN_VIDEO_KBPS = 150;
// invariant(math): the part of the output limit the video may use
export const OUTPUT_SHARE = 0.9;
export const SCENE_CRF = '16';
export const FINAL_CRF = '23';
export const PNG_LEVEL = 3;
// invariant(security): a small thread count keeps a job inside its memory cap
export const MOTION_THREADS = '2';

export const CAPTION = {
  sizes: [0.045, 0.036, 0.03],
  lines: 4,
  width: 0.86,
  glyph: 0.55,
  leading: 1.25,
  stroke: 0.12,
  padding: 0.5,
  /** Empty room kept between the drawing and the caption, in font sizes. */
  gap: 0.6,
} as const;

/**
 * How a scene's words and shapes come in. `delaySec` is when the first one starts (the scene is still fading in
 * from black), `maxShare` is how much of the scene the whole entrance may take, `captionDelaySec` and
 * `captionFadeSec` are for the caption, `fullWidthShare` is the width above which a shape only fades.
 */
// invariant(math): a calm entrance that is finished long before the words are read
export const ENTER = {
  delaySec: 0.25,
  // invariant(math): the entrances end before half of the scene has passed
  maxShare: 0.45,
  // invariant(math): about one frame at 30 frames a second
  minStaggerSec: 0.03,
  captionDelaySec: 0.35,
  captionFadeSec: 0.4,
  fullWidthShare: 0.6,
  edgePad: 3,
} as const;
// invariant(math): an illustration is a card and a few pieces; more would only cost an ffmpeg input each
export const MAX_ART_PIECES = 10;
// invariant(math): the illustration fades in first, before the words
export const ART_FADE = { delaySec: 0.1, lengthSec: 0.5 } as const;
/** Layer ids whose pieces come in from the reading start instead of from below. */
export const SIDE_ENTRY_IDS = /^(?:item|step)-/u;
// invariant(math): a sideways entrance travels this many times further than a rise
export const SIDE_SLIDE_FACTOR = 2.5;
// invariant(math): more entering pieces than this are baked into the background (an ffmpeg input each)
export const MAX_ENTERS = 10;
// invariant(math): the soft light over the background is drawn this much larger and drifts across the difference
export const AMBIENT_OVERSCAN = 1.08;
// invariant(math): a count-up or a growing chart gets at most this share of its scene, so the final figure rests
export const ANIMATION_SHARE = 0.55;

export const BITS_PER_BYTE = 8;
export const BITS_PER_KILOBIT = 1000;
export const MS_PER_SECOND = 1000;
export const PERCENT = 100;

// invariant(math): the colour font of the worker image; an emoji of a scene is set with it
export const EMOJI_FONT = 'Noto Color Emoji';
