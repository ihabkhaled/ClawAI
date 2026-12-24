import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * Every shared limit and switch of the convert worker (rules/76). The worker has no database: the
 * calling service hosts these, and sends the current values with each job. The worker takes `max`
 * of each definition as a ceiling no caller can pass. Media defaults are the owner's
 * short-and-small ones (2026-12-22).
 */
const MB = 1_048_576;
const general = settingBuilders('File conversion');
const media = settingBuilders('Audio and video conversion');
const heavy = settingBuilders('Drawn and joined video');

export const convertWorkerSettings = defineRegistry('convert', {
  enabled: general.flag('convert.enabled', 'Run file conversions. Off refuses every job.'),
  concurrency: general.int('convert.concurrency', 'jobs', [2, 1, 8], 'Non-media jobs at once.'),
  queueMaxDepth: general.int(
    'convert.queueMaxDepth',
    'jobs',
    [8, 0, 100],
    'Jobs that may wait for a free slot; further ones are answered "busy".',
  ),
  queueWaitMs: general.int(
    'convert.queueWaitMs',
    'milliseconds',
    [60_000, 1000, 600_000],
    'Longest wait for a free slot before "busy".',
  ),
  timeoutMs: general.int(
    'convert.timeoutMs',
    'milliseconds',
    [120_000, 1000, 900_000],
    'Wall-clock limit of one job; the whole process tree is killed after it.',
  ),
  maxInputBytes: general.int(
    'convert.maxInputBytes',
    'bytes',
    [50 * MB, MB, 200 * MB],
    'Total size of the files one job may read.',
  ),
  maxInputFiles: general.int(
    'convert.maxInputFiles',
    'files',
    [20, 1, 200],
    'Files one job reads.',
  ),
  maxOutputBytes: general.int(
    'convert.maxOutputBytes',
    'bytes',
    [50 * MB, MB, 200 * MB],
    'Total size of the files one job may produce.',
  ),
  maxOutputFiles: general.int(
    'convert.maxOutputFiles',
    'files',
    [20, 1, 200],
    'Files one job produces.',
  ),
  maxMemoryBytes: general.int(
    'convert.maxMemoryBytes',
    'bytes',
    [1024 * MB, 128 * MB, 2000 * MB],
    'Memory one job may use; above it the job is killed. Keep below the container limit.',
  ),
  maxPages: general.int('convert.maxPages', 'pages', [500, 1, 5000], 'Pages of one document.'),
  maxPixels: general.int(
    'convert.maxPixels',
    'pixels',
    [40_000_000, 1_000_000, 100_000_000],
    'Pixels of one decoded image or video frame.',
  ),
  maxEntries: general.int(
    'convert.maxEntries',
    'entries',
    [1000, 1, 20_000],
    'Entries of one archive, or items of a similar listing.',
  ),
  videoEnabled: media.flag('convert.video.enabled', 'Allow video jobs.'),
  videoMaxDurationSec: media.int(
    'convert.video.maxDurationSec',
    'seconds',
    [60, 1, 1800],
    'Longest video a job accepts.',
  ),
  videoMaxInputBytes: media.int(
    'convert.video.maxInputBytes',
    'bytes',
    [25 * MB, MB, 200 * MB],
    'Largest video a job accepts.',
  ),
  videoMaxHeight: media.int(
    'convert.video.maxHeight',
    'pixels',
    [720, 144, 2160],
    'Tallest video a job produces.',
  ),
  audioEnabled: media.flag('convert.audio.enabled', 'Allow audio jobs.'),
  audioMaxDurationSec: media.int(
    'convert.audio.maxDurationSec',
    'seconds',
    [300, 1, 7200],
    'Longest audio a job accepts.',
  ),
  audioMaxInputBytes: media.int(
    'convert.audio.maxInputBytes',
    'bytes',
    [15 * MB, MB, 200 * MB],
    'Largest audio file a job accepts.',
  ),
  mediaConcurrency: media.int(
    'convert.media.concurrency',
    'jobs',
    [1, 1, 4],
    'Audio and video jobs at once.',
  ),
  heavyConcurrency: heavy.int(
    'convert.heavy.concurrency',
    'jobs',
    [1, 1, 2],
    'Drawn and joined videos at once. They have a line of their own, so they never hold up a short conversion; each one uses both processors.',
  ),
  heavyQueueWaitMs: heavy.int(
    'convert.heavy.queueWaitMs',
    'milliseconds',
    [300_000, 1000, 900_000],
    'Longest wait of a drawn or joined video for the one free place before "busy".',
  ),
  heavyTimeoutMs: heavy.int(
    'convert.heavy.timeoutMs',
    'milliseconds',
    [600_000, 60_000, 900_000],
    'Wall-clock limit of one drawn or joined video; every program of the job is killed after it.',
  ),
  heavyMaxInputBytes: heavy.int(
    'convert.heavy.maxInputBytes',
    'bytes',
    [150 * MB, MB, 200 * MB],
    'Storyboard, clips, pictures and sound of one drawn or joined video together.',
  ),
  heavyMaxInputFiles: heavy.int(
    'convert.heavy.maxInputFiles',
    'files',
    [50, 3, 200],
    'Files one drawn or joined video reads, the storyboard included.',
  ),
  heavyMaxOutputBytes: heavy.int(
    'convert.heavy.maxOutputBytes',
    'bytes',
    [50 * MB, MB, 200 * MB],
    'Largest drawn or joined video; a longer or sharper one is refused, never cut.',
  ),
  heavyMaxMemoryBytes: heavy.int(
    'convert.heavy.maxMemoryBytes',
    'bytes',
    [1536 * MB, 128 * MB, 2000 * MB],
    'Memory one drawn or joined video may use; above it the job is killed. Keep it below the container limit minus the scratch space.',
  ),
  heavyMaxDurationSec: heavy.int(
    'convert.heavy.maxDurationSec',
    'seconds',
    [60, 5, 600],
    'Longest drawn or joined video; the engines have their own, lower or equal, limits.',
  ),
  heavyMaxHeight: heavy.int(
    'convert.heavy.maxHeight',
    'pixels',
    [720, 480, 1080],
    'Short side of the largest drawn or joined video (720 is 720p).',
  ),
});
