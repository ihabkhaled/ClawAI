import { defineRegistry } from '@claw/shared-settings';

import { OCR_LANGUAGES } from './ocr-languages.constants';
import { settingBuilders } from './setting-builders.utility';

/**
 * OCR switches and limits (rules/76). Sizes, memory, pixels and total time come from the job limits
 * (`convert.*`).
 */
const { int, flag } = settingBuilders('File conversion');

/** One switch per language data file in the image, keyed by the tesseract code. */
export const ocrLanguageSettings = defineRegistry(
  'convert',
  Object.fromEntries(
    OCR_LANGUAGES.map((code) => [
      code,
      flag(`convert.ocr.language.${code}`, 'Turns reading this language on or off.'),
    ]),
  ),
);

export const ocrSettings = defineRegistry('convert', {
  enabled: flag('convert.ocr.enabled', 'Turns text recognition on or off. Off refuses it.'),
  searchablePdfEnabled: flag(
    'convert.ocr.searchablePdf.enabled',
    'Allows making a PDF whose scanned text can be searched and copied.',
  ),
  tableEnabled: flag(
    'convert.ocr.table.enabled',
    'Allows turning a photo of a table into XLSX or CSV.',
  ),
  maxPages: int(
    'convert.ocr.maxPages',
    'pages',
    [20, 1, 200],
    'Most pages one job reads. More is refused.',
  ),
  pageTimeoutMs: int(
    'convert.ocr.pageTimeoutMs',
    'milliseconds',
    [30_000, 5000, 300_000],
    'Longest one recognition pass of a page may take.',
  ),
  minConfidence: int(
    'convert.ocr.minConfidence',
    'percent',
    [40, 0, 100],
    'Below this average confidence no file is delivered.',
  ),
  warnConfidence: int(
    'convert.ocr.warnConfidence',
    'percent',
    [80, 0, 100],
    'Pages and cells below this confidence are reported as uncertain.',
  ),
  numberConfidence: int(
    'convert.ocr.numberConfidence',
    'percent',
    [98, 60, 100],
    'Arabic and Persian numbers read below this confidence are listed for the user to check.',
  ),
  dpi: int('convert.ocr.dpi', 'dpi', [300, 150, 400], 'Density PDF pages are read at.'),
});
