import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/** PDF switches and numbers (rules/76). Size, page, time and memory limits are the shared ones. */
const { int, flag } = settingBuilders('PDF operations');

export const pdfSettings = defineRegistry('convert', {
  enabled: flag('convert.pdf.enabled', 'Allow PDF operations.'),
  passwordEnabled: flag(
    'convert.pdf.password.enabled',
    'Allow adding or removing a PDF password with the password the user supplies.',
  ),
  formsEnabled: flag('convert.pdf.forms.enabled', 'Allow filling PDF forms.'),
  exportEnabled: flag('convert.pdf.export.enabled', 'Allow PDF to page images or plain text.'),
  renderDpi: int(
    'convert.pdf.renderDpi',
    'dots per inch',
    [150, 36, 300],
    'Resolution of page images made from a PDF.',
  ),
  minSavingPercent: int(
    'convert.pdf.compress.minSavingPercent',
    'percent',
    [5, 1, 50],
    'A PDF made smaller by less than this is not delivered as compressed.',
  ),
  imageEdgeMedium: int(
    'convert.pdf.compress.imageEdgeMediumPx',
    'pixels',
    [2000, 500, 8000],
    'Longest side of a picture in a PDF compressed at medium quality.',
  ),
  imageEdgeLow: int(
    'convert.pdf.compress.imageEdgeLowPx',
    'pixels',
    [1200, 300, 8000],
    'Longest side of a picture in a PDF compressed at low quality.',
  ),
  imageQualityMedium: int(
    'convert.pdf.compress.imageQualityMedium',
    'percent',
    [65, 1, 100],
    'Encoding quality of pictures in a PDF compressed at medium quality.',
  ),
  imageQualityLow: int(
    'convert.pdf.compress.imageQualityLow',
    'percent',
    [40, 1, 100],
    'Encoding quality of pictures in a PDF compressed at low quality.',
  ),
  watermarkMaxChars: int(
    'convert.pdf.watermark.maxChars',
    'characters',
    [100, 1, 500],
    'Longest text of a watermark.',
  ),
  watermarkOpacityPercent: int(
    'convert.pdf.watermark.opacityPercent',
    'percent',
    [20, 5, 60],
    'How strongly a watermark covers the page.',
  ),
});
