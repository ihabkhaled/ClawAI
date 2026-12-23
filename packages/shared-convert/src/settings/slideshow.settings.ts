import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The slideshow's own limits and switch (rules/76). Length, size, height and on/off come from the
 * shared `convert.video.*` settings; `convert.video.slideshow.enabled` and `.secondsPerImage`
 * belong to the video engine's file and are reused, not declared twice.
 */
const { int, flag } = settingBuilders('Video conversion');

export const slideshowSettings = defineRegistry('convert', {
  audioEnabled: flag(
    'convert.slideshow.audio.enabled',
    'Allow adding a sound file to a video made from pictures.',
  ),
  maxImages: int(
    'convert.slideshow.maxImages',
    'pictures',
    [20, 1, 200],
    'Pictures one slideshow video may use.',
  ),
  minSecondsPerImage: int(
    'convert.slideshow.minSecondsPerImage',
    'seconds',
    [1, 1, 10],
    'Shortest time a picture may show; a request that needs less is refused.',
  ),
});
