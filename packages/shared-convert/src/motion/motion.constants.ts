import { MotionMove, MotionSceneKind, MotionShape, MotionStyle } from './motion.enums';

// invariant(security): hard ceilings of the schema; the admin settings (media.motion.*) may only go lower, and the registry maximums equal these
export const MOTION_CEILING_SCENES = 60;
// invariant(security): see MOTION_CEILING_SCENES
export const MOTION_CEILING_PICTURES = 40;
// invariant(security): see MOTION_CEILING_SCENES
export const MOTION_CEILING_TEXT = 1000;
// invariant(security): longest storyboard the schema accepts in seconds; the asked length is checked separately against the admin maximum
export const MOTION_CEILING_TOTAL_SECONDS = 600;
// invariant(math): a scene shorter than one second cannot be read or drawn
export const MOTION_SCENE_SECONDS_MIN = 1;
// invariant(math): a scene longer than this is a still frame; the model must split it
export const MOTION_SCENE_SECONDS_MAX = 30;
// invariant(security): bounds list, steps and compare scenes
export const MOTION_MAX_ITEMS = 8;
// invariant(security): bounds one list entry, a heading and a value
export const MOTION_MAX_ITEM_LETTERS = 120;
// invariant(security): bounds the value of a number scene such as "85%"
export const MOTION_MAX_VALUE_LETTERS = 40;
// invariant(security): bounds chart points and the label of each
export const MOTION_CHART_POINTS_MAX = 12;
// invariant(math): a chart needs two points to show a comparison
export const MOTION_CHART_POINTS_MIN = 2;
// invariant(security): bounds a chart label
export const MOTION_CHART_LABEL_LETTERS = 40;
// invariant(security): bounds a chart value so the drawing cannot overflow
export const MOTION_CHART_VALUE_ABS_MAX = 1_000_000_000;
// invariant(security): bounds an asset id, which is only ever looked up, never a path
export const MOTION_ASSET_ID_MAX = 64;
// invariant(security): bounds the text of a storyboard sent as a string
export const MOTION_RAW_TEXT_MAX = 200_000;
// invariant(math): the one list of picture shapes, shared by the drawn-video and the clip-joining engines
export const MOTION_SHAPES = ['16:9', '9:16', '1:1'] as const;
// invariant(math): the one list of looks; the worker's style table has exactly these keys
export const MOTION_STYLE_IDS = ['clean', 'bold', 'night', 'paper', 'neon', 'story'] as const;
// invariant(math): the one list of scene kinds; the worker's drawers cover exactly these
export const MOTION_SCENE_KINDS = [
  'title',
  'text',
  'picture',
  'picture-text',
  'list',
  'quote',
  'chart',
  'number',
  'steps',
  'compare',
  'logo',
  'clip',
  'end',
] as const;
// invariant(math): the one list of ways a scene comes in
export const MOTION_MOVES = ['none', 'fade', 'slide', 'zoom', 'wipe'] as const;
// invariant(math): the heights the worker draws and joins; the height is the short side
export const MOTION_HEIGHTS = [480, 720, 1080] as const;
// invariant(math): the frame rates the worker draws
export const MOTION_FPS = [24, 30] as const;
// invariant(math): the storyboard version this code reads
export const MOTION_VERSION = 1;

export const MOTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
export const MOTION_ASSET_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
// oxlint-disable-next-line security/detect-unsafe-regex -- at most three short subtags, so the match cannot run away
export const MOTION_LANGUAGE_PATTERN = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
// invariant(security): the picture a scene names is one emoji (a flag, or one pictograph with its joined parts), never text or markup
export const MOTION_ICON_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- every repeat starts with a different code point and at most four follow, so it cannot run away
  /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\p{Emoji_Modifier}?\uFE0F?(?:\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}?\uFE0F?){0,4})$/u;
export const MOTION_ELLIPSIS = '…';
export const MOTION_DEFAULT_MOVE = MotionMove.Fade;
export const MOTION_DEFAULT_CAPTIONS = true;
export const MOTION_DEFAULT_STYLE = MotionStyle.Clean;
export const MOTION_DEFAULT_SHAPE = MotionShape.Wide;

export const MOTION_KINDS_WITH_ITEMS: readonly MotionSceneKind[] = [
  MotionSceneKind.List,
  MotionSceneKind.Steps,
  MotionSceneKind.Compare,
];
