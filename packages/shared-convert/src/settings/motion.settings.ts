import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The drawn-video engine's own limits and switch (rules/76). Size of the input, time, memory and
 * output size of the job come from the shared `convert.heavy.*` settings; these are the numbers
 * that belong to this engine alone. The maxima equal the schema ceilings in `motion.constants.ts`.
 */
const MB = 1_048_576;
const { int, flag } = settingBuilders('Drawn video');

export const motionSettings = defineRegistry('convert', {
  enabled: flag('convert.motion.enabled', 'Allow drawn (motion) videos.'),
  maxScenes: int('convert.motion.maxScenes', 'scenes', [20, 1, 60], 'Scenes in one drawn video.'),
  maxSeconds: int(
    'convert.motion.maxSeconds',
    'seconds',
    [60, 1, 600],
    'Longest drawn video; raise it on a bigger server.',
  ),
  maxSceneSeconds: int(
    'convert.motion.maxSceneSeconds',
    'seconds',
    [20, 1, 30],
    'Longest single scene.',
  ),
  maxPictures: int(
    'convert.motion.maxPictures',
    'pictures',
    [12, 0, 40],
    'Different pictures in one video.',
  ),
  maxLayersPerScene: int(
    'convert.motion.maxLayersPerScene',
    'layers',
    [24, 1, 100],
    'Drawn layers and pictures in one frame.',
  ),
  maxTextPerScene: int(
    'convert.motion.maxTextPerScene',
    'letters',
    [280, 40, 1000],
    'Letters of heading, body and items in one scene.',
  ),
  maxFps: int('convert.motion.maxFps', 'frames per second', [30, 24, 30], 'Highest frame rate.'),
  maxAnimatedSeconds: int(
    'convert.motion.maxAnimatedSeconds',
    'seconds',
    [3, 1, 10],
    'How long a chart or a counting number moves before it holds.',
  ),
  maxPipeBytes: int(
    'convert.motion.maxPipeBytes',
    'bytes',
    [24 * MB, MB, 128 * MB],
    'Drawn frames of one animated scene held in memory.',
  ),
  renderTimeoutSeconds: int(
    'convert.motion.renderTimeoutSeconds',
    'seconds',
    [300, 60, 900],
    'Wall-clock limit of one whole drawn video.',
  ),
  musicPercent: int(
    'convert.motion.musicPercent',
    'percent',
    [18, 0, 100],
    'Music volume under the voice.',
  ),
});
