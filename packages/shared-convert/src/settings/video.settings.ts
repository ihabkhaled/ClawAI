import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The video engine's own limits and switches (rules/76), next to the shared `convert.video.*` ones
 * (length, size, height, on/off). Starting values are the owner's "short and small" ones.
 */
const { int, flag } = settingBuilders('Video conversion');

export const videoEngineSettings = defineRegistry('convert', {
  convertEnabled: flag('convert.video.convert.enabled', 'Allow changing the video container.'),
  trimEnabled: flag('convert.video.trim.enabled', 'Allow trimming and splitting videos.'),
  mergeEnabled: flag('convert.video.merge.enabled', 'Allow joining videos.'),
  compressEnabled: flag('convert.video.compress.enabled', 'Allow making videos smaller.'),
  editEnabled: flag(
    'convert.video.edit.enabled',
    'Allow resize, crop, rotate, mute, speed and volume.',
  ),
  gifEnabled: flag('convert.video.gif.enabled', 'Allow making GIFs from video.'),
  framesEnabled: flag('convert.video.frames.enabled', 'Allow taking still pictures from video.'),
  audioExtractEnabled: flag('convert.video.audio.enabled', 'Allow taking the sound out of video.'),
  subtitlesEnabled: flag('convert.video.subtitles.enabled', 'Allow reading and adding subtitles.'),
  slideshowEnabled: flag('convert.video.slideshow.enabled', 'Allow a video made from pictures.'),
  maxMergeInputs: int(
    'convert.video.merge.maxInputs',
    'files',
    [10, 2, 30],
    'Videos or pictures one joined video may use.',
  ),
  gifMaxDurationSec: int(
    'convert.video.gif.maxDurationSec',
    'seconds',
    [15, 1, 60],
    'Longest GIF.',
  ),
  gifMaxWidth: int('convert.video.gif.maxWidth', 'pixels', [640, 100, 1280], 'Widest GIF.'),
  gifFps: int('convert.video.gif.fps', 'frames per second', [12, 1, 30], 'GIF frame rate.'),
  maxFrames: int('convert.video.frames.max', 'pictures', [20, 1, 200], 'Stills from one video.'),
  maxSplitParts: int('convert.video.split.maxParts', 'files', [20, 2, 200], 'Parts of one split.'),
  minVideoKbps: int(
    'convert.video.compress.minKbps',
    'kbit/s',
    [80, 20, 1000],
    'Quality floor when compressing to a size; below it the request is refused.',
  ),
  minSpeedPercent: int(
    'convert.video.minSpeedPercent',
    'percent',
    [25, 10, 100],
    'Slowest speed a job may ask for.',
  ),
  maxSpeedPercent: int(
    'convert.video.maxSpeedPercent',
    'percent',
    [400, 100, 1000],
    'Fastest speed a job may ask for.',
  ),
  slideshowSecondsPerImage: int(
    'convert.video.slideshow.secondsPerImage',
    'seconds',
    [3, 1, 30],
    'How long each picture shows in a slideshow video.',
  ),
  maxSubtitleBytes: int(
    'convert.video.subtitles.maxBytes',
    'bytes',
    [1_048_576, 1024, 4_194_304],
    'Largest subtitle file read.',
  ),
});
