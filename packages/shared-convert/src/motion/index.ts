export {
  MOTION_CEILING_PICTURES,
  MOTION_CEILING_SCENES,
  MOTION_CEILING_TEXT,
  MOTION_CEILING_TOTAL_SECONDS,
  MOTION_FPS,
  MOTION_HEIGHTS,
  MOTION_ICON_PATTERN,
  MOTION_MOVES,
  MOTION_SCENE_KINDS,
  MOTION_SCENE_SECONDS_MAX,
  MOTION_SCENE_SECONDS_MIN,
  MOTION_SHAPES,
  MOTION_STYLE_IDS,
  MOTION_VERSION,
} from './motion.constants';
export {
  MotionChangeCode,
  MotionChartType,
  MotionMove,
  MotionSceneKind,
  MotionShape,
  MotionStyle,
} from './motion.enums';
export type {
  MotionChange,
  MotionChart,
  MotionLimits,
  MotionNormaliseOptions,
  MotionNormaliseResult,
  MotionScene,
  MotionSpec,
} from './motion.types';
export { normaliseMotionSpec } from './motion-normalise.utility';
export { motionChartSchema, motionSceneSchema, motionSpecSchema } from './motion-spec.schema';
