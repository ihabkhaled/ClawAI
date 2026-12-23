import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * The limits and switch of in-place Office editing (rules/76). Size, entry, slide, time and memory
 * limits come from the job (`convert.*`).
 */
const { int, flag } = settingBuilders('File conversion');

export const officeEditSettings = defineRegistry('office-edit', {
  enabled: flag(
    'office-edit.enabled',
    'Edit uploaded Word, Excel and PowerPoint files in place. Off refuses such edits.',
  ),
  maxOperations: int(
    'office-edit.maxOperations',
    'operations',
    [500, 1, 5000],
    'Most changes one edit of an Office file may make.',
  ),
  maxInflatedBytes: int(
    'office-edit.maxInflatedBytes',
    'bytes',
    [209_715_200, 1_048_576, 524_288_000],
    'Largest unpacked size of an Office file that may be edited.',
  ),
  maxCalculatedFormulas: int(
    'office-edit.maxCalculatedFormulas',
    'formulas',
    [50_000, 0, 500_000],
    'Most spreadsheet formulas worked out again after an edit. The rest is left for Excel; 0 turns it off.',
  ),
  maxCalculationMs: int(
    'office-edit.maxCalculationMs',
    'ms',
    [5000, 100, 60_000],
    'Longest time one edit spends on working formulas out again. The rest is left for Excel.',
  ),
  maxCalculationBytes: int(
    'office-edit.maxCalculationBytes',
    'bytes',
    [52_428_800, 1_048_576, 209_715_200],
    'Most sheet data read to work formulas out again after an edit. Above it they are left for Excel.',
  ),
});
