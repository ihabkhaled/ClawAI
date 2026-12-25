import type { SCENE_KINDS, SCENE_SHAPES, SCENE_STYLES } from './scene.constants';
import type {
  ArtMotion,
  ChartKind,
  PictureFit,
  SceneDecor,
  SceneLayerRole,
  SceneWarning,
  ScriptKind,
  TextAlign,
} from './scene.enums';

export type SceneKind = (typeof SCENE_KINDS)[number];
export type SceneShape = (typeof SCENE_SHAPES)[number];
export type SceneStyleId = (typeof SCENE_STYLES)[number];
/** Latin digits, Arabic-Indic (U+0660) or Persian (U+06F0). */
export type DigitSystem = 'latn' | 'arab' | 'arabext';

/** What a drawing needs of one MotionSpec scene. Fields a model writes are read defensively. */
export interface SceneInput {
  readonly id: string;
  readonly seconds: number;
  readonly kind: SceneKind;
  readonly heading?: string | undefined;
  readonly body?: string | undefined;
  readonly items?: readonly unknown[] | undefined;
  readonly value?: unknown;
  readonly chart?: unknown;
  readonly assetId?: string | undefined;
  /** One emoji, or the name of a built-in illustration; anything else is ignored. */
  readonly icon?: unknown;
}

export interface SceneContext {
  readonly style: SceneStyleId;
  readonly language: string;
  readonly shape: SceneShape;
  /** The `height` field of the spec: 480, 720 or 1080. */
  readonly height: number;
  /** Pixel size when the assembler decides it; otherwise derived from shape and height. */
  readonly frame?: Size | undefined;
  /** 0 to 1: how far a counting number or a chart has grown. Default 1 (finished). */
  readonly progress?: number | undefined;
  /** Pixels at the bottom the caption band covers: the drawing keeps its content above them. */
  readonly bottomReserve?: number | undefined;
  /** The digit system of the whole video; found from this scene's own text when not given. */
  readonly digits?: DigitSystem | undefined;
  /** The picture chosen for this scene from the whole video (null: none). Not given: the scene chooses alone. */
  readonly picture?: string | null | undefined;
}

/**
 * One piece of the moving decoration: a small drawing of its own size, placed and moved by the compositor.
 * `amount` is pixels (bob, drift), radians (sway), a share of the size (pulse) or the strip length (fall, rise, flow).
 */
export interface ArtPart {
  readonly svg: string;
  /** An emoji the engine sets with the colour font instead of the SVG. */
  readonly glyph?: string | undefined;
  readonly box: Box;
  readonly motion: ArtMotion;
  readonly amount: number;
  readonly periodSec: number;
  /** 0 to 1: where in its cycle the piece starts. */
  readonly phase: number;
}

/** A piece of a drawing in the 400 by 400 space of the illustrations. */
export interface ArtPiece {
  readonly box: readonly [number, number, number, number];
  readonly body: string;
  readonly glyph?: string;
  readonly motion: ArtMotion;
  readonly amount?: number;
  readonly periodSec?: number;
  readonly phase?: number;
}

export interface ArtDrawing {
  /** Top and bottom colour of the little sky the drawing sits in. */
  readonly sky: readonly [string, string];
  /** What never moves. */
  readonly ground: string;
  readonly pieces: readonly ArtPiece[];
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Frame extends Size {
  /** One hundredth of the short side: every size in a drawing is a multiple of it. */
  readonly unit: number;
  readonly margin: number;
  readonly safe: Box;
}

/** One transparent, full-frame SVG: the compositor can move, fade or reveal it alone. */
export interface SceneLayer {
  readonly id: string;
  readonly role: SceneLayerRole;
  readonly svg: string;
  /** Where the visible content is, so a movement can crop to it. */
  readonly box: Box;
}

/** A place the compositor puts a stored picture or clip; pictures sit between the background and the layers. */
export interface PictureSlot {
  readonly id: string;
  readonly assetId: string;
  readonly box: Box;
  readonly fit: PictureFit;
  readonly cornerRadius: number;
  readonly video: boolean;
  readonly slowZoom: boolean;
}

/** SVG pieces of a decoration: what is drawn and what it needs defined. */
export interface Drawn {
  readonly body: string;
  readonly defs: string;
}

/** A style's decoration: `fixed` is tied to the frame's edges, `ambient` is light and pattern that may drift. */
export interface Decor {
  readonly fixed: Drawn;
  readonly ambient: Drawn | null;
}

export interface SceneDrawing {
  readonly kind: SceneKind;
  readonly width: number;
  readonly height: number;
  readonly rtl: boolean;
  readonly background: SceneLayer;
  /** Soft light over the background that the compositor may drift; null for a style without any. */
  readonly ambient: SceneLayer | null;
  readonly pictures: readonly PictureSlot[];
  readonly layers: readonly SceneLayer[];
  /** The moving decoration, back to front: specks over the background, then the illustration and its pieces. */
  readonly art: readonly ArtPart[];
  /** True when a line mixes a complex script with another one: render it with the shaping renderer (sharp), not resvg. */
  readonly shapedText: boolean;
  readonly warnings: readonly SceneWarning[];
}

export interface ScenePalette {
  readonly decor: SceneDecor;
  readonly serif: boolean;
  readonly backgroundFrom: string;
  readonly backgroundTo: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentText: string;
  readonly series: readonly string[];
  readonly headingWeight: number;
  readonly bodyWeight: number;
  /** Headings are set in the monospaced face (Latin letters only). */
  readonly mono: boolean;
  /** Headings are set in capitals (only scripts that have case change). */
  readonly upperHeadings: boolean;
  /** Corner radius of cards, in units. */
  readonly radius: number;
}

export interface DrawContext {
  readonly frame: Frame;
  readonly palette: ScenePalette;
  readonly language: string;
  readonly shape: SceneShape;
  readonly progress: number;
  readonly digits: DigitSystem;
  readonly rtl: boolean;
  readonly warnings: Set<SceneWarning>;
  readonly shaped: { value: boolean };
  /** The smallest type size any block of the scene was set in, in pixels. */
  readonly smallest: { value: number };
}

export interface FittedText {
  readonly lines: readonly string[];
  readonly size: number;
  readonly lineHeight: number;
  readonly height: number;
  readonly rtl: boolean;
  readonly scripts: ReadonlySet<ScriptKind>;
}

export interface TextStyle {
  readonly weight: number;
  readonly fill: string;
  readonly align: TextAlign;
  readonly opacity?: number;
  readonly mono?: boolean;
}

export interface ChartPoint {
  readonly label: string;
  readonly value: number;
}

export interface ChartData {
  readonly kind: ChartKind;
  readonly points: readonly ChartPoint[];
  readonly unit: string;
}

export interface ParsedNumber {
  readonly prefix: string;
  readonly suffix: string;
  readonly amount: number;
  readonly decimals: number;
  readonly grouped: boolean;
}

export interface ScenePart {
  readonly pictures: readonly PictureSlot[];
  readonly layers: readonly SceneLayer[];
}

export type KindDrawer = (ctx: DrawContext, scene: SceneInput) => ScenePart;

export type Reader = Readonly<Record<string, unknown>>;

export interface FitOptions {
  readonly maxSize: number;
  readonly minSize: number;
  readonly weight: number;
  readonly lineHeight: number;
  /** A number or a name that must not be cut in two: shrink instead of wrapping. */
  readonly singleLine?: boolean;
  /** Set in the monospaced face: every Latin letter is one width. */
  readonly mono?: boolean;
}

export interface FlowBlock extends FitOptions {
  readonly id: string;
  readonly text: string;
  readonly fill: string;
  /** The biggest part of the area this block may take. */
  readonly maxShare: number;
  readonly gap?: number;
  readonly opacity?: number;
}

export interface FlowResult {
  readonly layers: SceneLayer[];
  readonly top: number;
  readonly bottom: number;
}

export type Vertical = 'top' | 'middle' | 'bottom';

export interface SceneTexts {
  readonly heading: string;
  readonly body: string;
}

export interface RowsOptions {
  readonly idPrefix: string;
  readonly leaderWidth: number;
  readonly leaderGap: number;
  readonly gap: number;
  readonly maxRowHeight: number;
  readonly maxSize: number;
  readonly minSize: number;
  readonly weight: number;
  readonly fill: string;
  readonly vertical: 'top' | 'middle';
  readonly leader: (index: number, centerX: number, centerY: number, rowHeight: number) => string;
}

export interface RowsResult {
  readonly layers: SceneLayer[];
  readonly boxes: Box[];
  readonly size: number;
}
