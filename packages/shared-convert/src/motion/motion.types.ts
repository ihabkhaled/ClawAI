import type { z } from 'zod';

import type { MotionChangeCode, MotionShape, MotionStyle } from './motion.enums';
import type { motionChartSchema, motionSceneSchema, motionSpecSchema } from './motion-spec.schema';

export type MotionSpec = z.infer<typeof motionSpecSchema>;
export type MotionScene = z.infer<typeof motionSceneSchema>;
export type MotionChart = z.infer<typeof motionChartSchema>;

export interface MotionLimits {
  maxScenes: number;
  maxPictures: number;
  maxTextPerScene: number;
}

export interface MotionNormaliseOptions {
  totalSeconds: number;
  shape: MotionShape;
  height: MotionSpec['height'];
  fps: MotionSpec['fps'];
  language: string;
  style?: MotionStyle;
  limits: MotionLimits;
  /** The ids the caller really owns; any other id is dropped. Absent: only the id's form is checked. */
  assetIds?: readonly string[];
}

export interface MotionChange {
  code: MotionChangeCode;
  path: string;
  detail?: string;
}

export interface MotionNormaliseResult {
  ok: boolean;
  spec?: MotionSpec;
  changes: MotionChange[];
  /** Why the storyboard could not be repaired; never holds the model's text. */
  problems: string[];
}
