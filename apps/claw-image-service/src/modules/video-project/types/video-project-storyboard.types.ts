import type { MotionSpec } from '@claw/shared-convert';

import type { FilmedBoard, VideoLook, VideoShape } from './video-project-plan.types';
import type { VideoProjectSettings } from './video-project-settings.types';

export interface StoryboardCheckContext {
  look: VideoLook;
  shape: VideoShape;
  maxSeconds: number;
  settings: VideoProjectSettings;
  assetIds: readonly string[];
  voice: boolean;
}

export type StoryboardCheck =
  { ok: true; board: FilmedBoard | MotionSpec } | { ok: false; issues: string[] };
