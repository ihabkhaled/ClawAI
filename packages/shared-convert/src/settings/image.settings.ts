import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * Limits and switches of the image engine (rules/76). The per-job limits (bytes, pixels, pages,
 * files, time, memory) come with the job in FileJobLimits; these are the image-only ones.
 */
const MB = 1_048_576;
const { int, flag } = settingBuilders('Image conversion');

export const imageEngineSettings = defineRegistry('convert', {
  enabled: flag('convert.image.enabled', 'Allow image jobs.'),
  qrEnabled: flag('convert.image.qrEnabled', 'Allow making QR codes.'),
  svgEnabled: flag('convert.image.svgEnabled', 'Allow SVG input.'),
  iconsEnabled: flag('convert.image.iconsEnabled', 'Allow favicon and app icon bundles.'),
  pdfEnabled: flag('convert.image.pdfEnabled', 'Allow images to PDF.'),
  maxOutputEdgePx: int(
    'convert.image.maxOutputEdgePx',
    'pixels',
    [8192, 256, 16_000],
    'Longest side of a produced image.',
  ),
  maxFrames: int(
    'convert.image.maxFrames',
    'frames',
    [300, 1, 2000],
    'Most frames of an animation a job accepts.',
  ),
  maxTotalPixels: int(
    'convert.image.maxTotalPixels',
    'pixels',
    [100_000_000, 1_000_000, 400_000_000],
    'Frames times frame area of one animated image.',
  ),
  maxUpscaleFactor: int(
    'convert.image.maxUpscaleFactor',
    'times',
    [4, 1, 16],
    'Most a picture may be enlarged.',
  ),
  targetSearchSteps: int(
    'convert.image.targetSearchSteps',
    'tries',
    [8, 2, 12],
    'Encodes tried to reach a requested file size.',
  ),
  svgMaxBytes: int('convert.image.svgMaxBytes', 'bytes', [MB, 1024, 10 * MB], 'Largest SVG read.'),
  svgMaxElements: int(
    'convert.image.svgMaxElements',
    'elements',
    [5000, 10, 100_000],
    'Most elements of one SVG, counting every copy made by <use>.',
  ),
  svgTimeoutMs: int(
    'convert.image.svgTimeoutMs',
    'milliseconds',
    [40_000, 5000, 120_000],
    'Wall-clock limit of a job that draws an SVG; never above the limit of any job.',
  ),
  qrDefaultSizePx: int(
    'convert.image.qrDefaultSizePx',
    'pixels',
    [1024, 128, 4096],
    'Width of a QR image when none is asked for.',
  ),
  qrMaxBytes: int(
    'convert.image.qrMaxBytes',
    'bytes',
    [1500, 16, 2331],
    'Longest text put in one QR code.',
  ),
  qualityLow: int('convert.image.qualityLow', 'percent', [40, 1, 100], '"Low quality" encoding.'),
  qualityMedium: int(
    'convert.image.qualityMedium',
    'percent',
    [65, 1, 100],
    '"Medium quality" encoding.',
  ),
  qualityHigh: int(
    'convert.image.qualityHigh',
    'percent',
    [85, 1, 100],
    '"High quality" and default lossy encoding.',
  ),
  watermarkMaxChars: int(
    'convert.image.watermarkMaxChars',
    'characters',
    [100, 1, 500],
    'Longest text of a watermark on a picture.',
  ),
  watermarkOpacityPercent: int(
    'convert.image.watermarkOpacityPercent',
    'percent',
    [45, 5, 90],
    'How strongly a watermark covers a picture.',
  ),
});
