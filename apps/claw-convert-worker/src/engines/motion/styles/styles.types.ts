import type {
  AccentShape,
  BackdropKind,
  HeadingCase,
  MotionMove,
  MotionStyleId,
} from './styles.enums';

export type StyleColours = {
  background: string;
  backgroundEnd: string;
  surface: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  chart: readonly [string, string, string, string, string, string];
};

export type StyleFonts = {
  heading: readonly string[];
  body: readonly string[];
  headingArabic: readonly string[];
  bodyArabic: readonly string[];
  headingCjk: readonly string[];
  bodyCjk: readonly string[];
  /** Only the two faces the worker image has: Regular (400) and Bold (700). */
  headingWeight: 400 | 700;
  bodyWeight: 400 | 700;
  headingCase: HeadingCase;
};

/** Every size is a fraction of the frame height, so one style fits 480, 720 and 1080. */
export type StyleSizes = {
  title: number;
  heading: number;
  body: number;
  caption: number;
  number: number;
  margin: number;
  gap: number;
  lineHeight: number;
  radius: number;
};

export type StyleAccent = {
  shape: AccentShape;
  thickness: number;
  length: number;
};

export type StyleBackdrop = {
  kind: BackdropKind;
  angleDegrees: number;
  pattern: number;
};

export type StyleCaptions = {
  background: string;
  text: string;
  opacity: number;
  bottom: number;
  radius: number;
};

export type StyleMotion = {
  defaultMove: MotionMove;
  enterMs: number;
  exitMs: number;
  stagger: number;
  zoomStart: number;
  zoomEnd: number;
  slideDistance: number;
};

export type MotionStyle = {
  id: MotionStyleId;
  idea: string;
  colours: StyleColours;
  fonts: StyleFonts;
  sizes: StyleSizes;
  accent: StyleAccent;
  backdrop: StyleBackdrop;
  captions: StyleCaptions;
  motion: StyleMotion;
};
