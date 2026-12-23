import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The audio engine's own switches and numbers (rules/76). Duration, size and concurrency are the
 * shared `convert.audio.*` settings; these add what an audio job may do.
 */
const { int, flag } = settingBuilders('Audio and video conversion');

export const convertAudioSettings = defineRegistry('convert', {
  extractEnabled: flag('convert.audio.extract.enabled', 'Allow taking the audio out of a video.'),
  trimEnabled: flag('convert.audio.trim.enabled', 'Allow cutting audio.'),
  mergeEnabled: flag('convert.audio.merge.enabled', 'Allow joining audio files.'),
  volumeEnabled: flag('convert.audio.volume.enabled', 'Allow changing the volume.'),
  speedEnabled: flag('convert.audio.speed.enabled', 'Allow changing the speed.'),
  compressEnabled: flag('convert.audio.compress.enabled', 'Allow making audio files smaller.'),
  subtitlesEnabled: flag('convert.audio.subtitles.enabled', 'Allow writing SRT and VTT files.'),
  mp3Enabled: flag('convert.audio.mp3.enabled', 'Allow MP3 output.'),
  wavEnabled: flag('convert.audio.wav.enabled', 'Allow WAV output.'),
  m4aEnabled: flag('convert.audio.m4a.enabled', 'Allow M4A output.'),
  oggEnabled: flag('convert.audio.ogg.enabled', 'Allow OGG output.'),
  opusEnabled: flag('convert.audio.opus.enabled', 'Allow Opus output.'),
  flacEnabled: flag('convert.audio.flac.enabled', 'Allow FLAC output.'),
  maxSources: int(
    'convert.audio.maxSources',
    'files',
    [10, 2, 20],
    'Most audio files one job may join or convert.',
  ),
  minSpeedPercent: int(
    'convert.audio.minSpeedPercent',
    'percent',
    [50, 25, 100],
    'Slowest speed a job may ask for.',
  ),
  maxSpeedPercent: int(
    'convert.audio.maxSpeedPercent',
    'percent',
    [300, 100, 400],
    'Fastest speed a job may ask for.',
  ),
  maxGainDb: int(
    'convert.audio.maxGainDb',
    'dB',
    [30, 1, 60],
    'Largest volume change, up or down.',
  ),
  defaultBitrateKbps: int(
    'convert.audio.bitrateKbps',
    'kbps',
    [192, 64, 320],
    'Bitrate of lossy audio output when nothing smaller was asked for.',
  ),
  mediumBitrateKbps: int(
    'convert.audio.mediumBitrateKbps',
    'kbps',
    [128, 48, 256],
    'Bitrate when a smaller file is asked for.',
  ),
  lowBitrateKbps: int(
    'convert.audio.lowBitrateKbps',
    'kbps',
    [64, 32, 128],
    'Bitrate when the smallest file is asked for.',
  ),
  minBitrateKbps: int(
    'convert.audio.minBitrateKbps',
    'kbps',
    [32, 8, 96],
    'Lowest bitrate used to reach a target size; below it the request is refused.',
  ),
  lastCueSec: int(
    'convert.audio.lastCueSec',
    'seconds',
    [4, 1, 30],
    'How long a subtitle line stays when the transcript gives it no end time.',
  ),
  maxCues: int(
    'convert.audio.maxCues',
    'entries',
    [5000, 100, 50_000],
    'Most lines one subtitle file may have. A longer file is refused with the number.',
  ),
});
