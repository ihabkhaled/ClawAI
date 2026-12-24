import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * Limits and switches of mail merge (rules/76). Time, memory, output size and output count come
 * with every job (FileJobLimits).
 */
const MB = 1_048_576;
const { int, flag } = settingBuilders('Mail merge');

export const mailMergeSettings = defineRegistry('convert', {
  enabled: flag('convert.mailMerge.enabled', 'Fill a template from a table.'),
  combinedEnabled: flag(
    'convert.mailMerge.combinedEnabled',
    'Allow one combined document instead of one per row.',
  ),
  allowEmptyValues: flag(
    'convert.mailMerge.allowEmptyValues',
    'Write a row whose used field is empty. Off lists that row as missed.',
    false,
  ),
  maxRows: int('convert.mailMerge.maxRows', 'rows', [100, 1, 2000], 'Rows of one mail merge.'),
  maxFields: int('convert.mailMerge.maxFields', 'fields', [50, 1, 500], 'Different placeholders.'),
  maxPlaceholders: int(
    'convert.mailMerge.maxPlaceholders',
    'placeholders',
    [500, 1, 5000],
    'Placeholders written in one template.',
  ),
  maxValueChars: int(
    'convert.mailMerge.maxValueChars',
    'characters',
    [2000, 1, 30_000],
    'Longest cell value written into a document.',
  ),
  maxTemplateBytes: int(
    'convert.mailMerge.maxTemplateBytes',
    'bytes',
    [5 * MB, 1024, 50 * MB],
    'Largest template file.',
  ),
  maxInflatedBytes: int(
    'convert.mailMerge.maxInflatedBytes',
    'bytes',
    [50 * MB, MB, 200 * MB],
    'Largest unpacked size of a Word template.',
  ),
});
