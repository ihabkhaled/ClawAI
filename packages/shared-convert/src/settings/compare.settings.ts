import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/** Limits and the switch of the compare engine (rules/76), under the `convert` scope. */
const MB = 1_048_576;
const { int, flag } = settingBuilders('File comparison');

export const compareSettings = defineRegistry('convert', {
  enabled: flag('convert.compare.enabled', 'Compare two files and report the differences.'),
  // The ceiling also bounds the memory of the line matching (about 16 bytes times its square).
  maxDifferences: int(
    'convert.compare.maxDifferences',
    'differences',
    [2000, 1, 5000],
    'Most differences one report lists; more is refused, never cut.',
  ),
  maxLines: int(
    'convert.compare.maxLines',
    'lines',
    [50_000, 1, 500_000],
    'Longest text or document, in lines, that is compared.',
  ),
  maxTextBytes: int(
    'convert.compare.maxTextBytes',
    'bytes',
    [20 * MB, MB, 100 * MB],
    'Most text read out of one document.',
  ),
});
