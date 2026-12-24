import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The assemble engine's limits and switch (rules/76): joining generated clips, voice and music into
 * one video. Sizes of files, time and memory come from the job's own limits; these are the numbers
 * that belong to this engine alone.
 */
const { int, flag } = settingBuilders('Video assembly');

export const assembleSettings = defineRegistry('convert', {
  enabled: flag('convert.assemble.enabled', 'Allow joining clips, voice and music into one video.'),
  maxClips: int(
    'convert.assemble.maxClips',
    'clips',
    [12, 1, 30],
    'Clips one assembled video may join.',
  ),
  maxOutputSeconds: int(
    'convert.assemble.maxOutputSeconds',
    'seconds',
    [60, 5, 600],
    'Longest assembled video. Raise it only on a bigger server.',
  ),
  maxCaptions: int(
    'convert.assemble.maxCaptions',
    'captions',
    [200, 1, 2000],
    'Captions one assembled video may burn in.',
  ),
  maxCaptionChars: int(
    'convert.assemble.maxCaptionChars',
    'characters',
    [80, 20, 400],
    'Longest single caption; a longer one is refused.',
  ),
  maxFadeMs: int(
    'convert.assemble.maxFadeMs',
    'milliseconds',
    [1000, 0, 3000],
    'Longest fade between two clips.',
  ),
  musicPercent: int(
    'convert.assemble.musicPercent',
    'percent',
    [30, 0, 100],
    'Music level before it is lowered under the voice.',
  ),
  duckRatio: int(
    'convert.assemble.duckRatio',
    'ratio',
    [8, 1, 20],
    'How strongly music and clip sound are lowered while the voice speaks; 1 does not lower them.',
  ),
  loudnessTargetLufs: int(
    'convert.assemble.loudnessTargetLufs',
    'LUFS below full scale',
    [16, 9, 24],
    'Loudness the finished sound is brought to; 16 means minus 16 LUFS.',
  ),
  videoCrf: int(
    'convert.assemble.videoCrf',
    'CRF',
    [20, 14, 30],
    'Picture quality of the finished video; lower is sharper and larger.',
  ),
});
