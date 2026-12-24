import type { MotionSpec } from '@claw/shared-convert';
import type { FileJob, FileJobInput } from '@claw/shared-types';

export type MotionScene = MotionSpec['scenes'][number];
export type MotionKind = MotionScene['kind'];
export type MotionMove = MotionScene['move'];
export type MotionShape = MotionSpec['shape'];

/** The convert.motion.* values that come with each job (rules/76). */
export type MotionSettingValues = {
  enabled: boolean;
  maxScenes: number;
  maxSeconds: number;
  maxSceneSeconds: number;
  maxPictures: number;
  maxLayersPerScene: number;
  maxTextPerScene: number;
  maxFps: number;
  maxAnimatedSeconds: number;
  maxPipeBytes: number;
  renderTimeoutSeconds: number;
  musicPercent: number;
};

export type Size = { width: number; height: number };

export type LayerBox = { x: number; y: number; width: number; height: number };

/** A transparent full-frame drawing; `box` says where its content is. */
export type SceneLayer = { svg: string; box: LayerBox };

/** A place for a stored picture or clip. `cornerRadius` is in pixels. */
export type PictureSlot = {
  assetId: string;
  box: LayerBox;
  fit: 'cover' | 'contain';
  cornerRadius: number;
  video: boolean;
  slowZoom: boolean;
};

/** What the scenes folder draws for one scene: back to front, background, pictures, layers. */
export type SceneDrawingView = {
  background: SceneLayer;
  /** Soft light over the background that drifts slowly; null for a style without any. */
  ambient: SceneLayer | null;
  pictures: readonly PictureSlot[];
  layers: readonly SceneLayer[];
};

export type SceneRequest = {
  style: string;
  language: string;
  shape: MotionShape;
  height: number;
  frame: Size;
  /** Pixels at the bottom that the caption covers. */
  bottomReserve?: number;
  /** The digit system of the whole video. */
  digits?: string;
  /** 0 to 1, only for the animated kinds. */
  progress?: number;
};

/** The caption look of a style: sizes are fractions of the frame height. */
export type CaptionLook = {
  background: string;
  text: string;
  opacity: number;
  bottom: number;
  radius: number;
};

/** How a style brings its words in: seconds, seconds between two, and the slide as a share of the short side. */
export type EntranceLook = { enterSec: number; staggerSec: number; slide: number };

export type MotionDeps = {
  drawScene: (scene: MotionScene, request: SceneRequest) => SceneDrawingView;
  captionLook: (style: string) => CaptionLook;
  /** The flat colour a scene comes in from: the style's own background, so a change never dips to black. */
  introColour: (style: string) => string;
  entranceLook: (style: string) => EntranceLook;
  /** The one digit system of a video, from the digits its own text uses, else from its language. */
  digitsOf: (scenes: readonly MotionScene[], language: string) => string;
  localise: (text: string, digits: string) => string;
};

export type MotionAsset = FileJobInput & { index: number; assetId: string };

export type MotionAssets = ReadonlyMap<string, MotionAsset>;

export type SoundTrack = { asset: MotionAsset; durationSec: number };

export type MotionContext = {
  job: FileJob;
  spec: MotionSpec;
  settings: MotionSettingValues;
  deps: MotionDeps;
  assets: MotionAssets;
  size: Size;
  fps: number;
  digits: string;
  /** `Date.now()` value after which the whole render is refused. */
  deadline: number;
};

export type SceneClip = { path: string; frames: number };

/** A picture or clip that moves over the still background inside ffmpeg. */
export type MovingItem = {
  video: boolean;
  zoom: boolean;
  fit: 'cover' | 'contain';
  box: LayerBox;
  masked: boolean;
};

/** A cropped picture of one drawn layer that fades and slides in: where it sits and when. */
export type EnterItem = {
  x: number;
  y: number;
  delaySec: number;
  enterSec: number;
  /** Pixels it rises from below; 0 for a plain fade. */
  slidePx: number;
};

export type SceneGraphRequest = {
  size: Size;
  fps: number;
  frames: number;
  move: MotionMove;
  source: 'frames' | 'layers';
  items: readonly MovingItem[];
  hasTop: boolean;
  /** `#RRGGBB` the scene comes in from; black when missing. */
  intro?: string;
  /** Scene number: picks the transition among the movement's variants. */
  variant?: number;
  rtl?: boolean;
  /** The soft light over the background is an input that drifts. */
  ambient?: boolean;
  enters?: readonly EnterItem[];
  /** The caption fades in at this second (null: it is there from the start). */
  topDelaySec?: number | null;
};

/** The drawn layers of a scene as small pictures that come in, and the ones left in the background. */
export type EnteringLayers = { items: EnterItem[]; files: string[]; baked: SceneLayer[] };

export type SceneInputPlan = {
  ambient: number | null;
  items: readonly { input: number; mask: number | null }[];
  enters: readonly number[];
  top: number | null;
  count: number;
};

export type JoinGraphRequest = {
  clips: number;
  fps: number;
  lengthSec: number;
  voiceIndex: number | null;
  musicIndex: number | null;
  musicPercent: number;
};

export type SceneFiles = {
  /** Null: the base comes on standard input. */
  base: string | null;
  ambient?: string | null;
  enters?: readonly string[];
  items: readonly { path: string; seconds: number; mask: string | null }[];
  top: string | null;
};

export type StackItem =
  | { kind: 'svg'; layer: SceneLayer }
  | { kind: 'picture'; slot: PictureSlot }
  | { kind: 'png'; data: Buffer };

/** Where the words of a caption sit in the frame, in pixels. */
export type CaptionLayout = {
  lines: string[];
  fontSize: number;
  leading: number;
  lastBaseline: number;
  pad: number;
};
