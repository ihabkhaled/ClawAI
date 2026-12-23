import type { SettingValuesOf, slideshowSettings } from '@claw/shared-convert';
import type { FileEngine } from '@claw/shared-types';

import { createVideoEngine, videoEngine } from '../video';
import type { VideoSettingValues } from '../video/types/video.types';
import { createSlideshowEngine, slideshowValues, withSlideshow } from './slideshow.engine';

/** The registry's video engine: videos plus slideshows, with what an admin set. */
export function createVideoWithSlideshowEngine(
  video: VideoSettingValues,
  slideshow: SettingValuesOf<typeof slideshowSettings>,
): FileEngine {
  return withSlideshow(
    createVideoEngine(video),
    createSlideshowEngine(slideshowValues(video, slideshow)),
  );
}

export const videoWithSlideshowEngine = withSlideshow(videoEngine);
