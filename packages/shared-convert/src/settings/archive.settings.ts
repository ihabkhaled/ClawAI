import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * Archive switches and limits (rules/76). Sizes, entry counts, output counts, memory and time come
 * from the job limits (`convert.*`). The host registers these; see CLAUDE.md for what is carried.
 */
const { int, flag } = settingBuilders('File conversion');

export const archiveSettings = defineRegistry('convert', {
  enabled: flag('convert.archive.enabled', 'Allow archive jobs: pack, list, extract and merge.'),
  rarOpenEnabled: flag('convert.archive.rarOpenEnabled', 'Allow opening RAR archives.'),
  tarOutputEnabled: flag('convert.archive.tarOutputEnabled', 'Allow creating tar and tar.gz.'),
  maxCompressionRatio: int(
    'convert.archive.maxCompressionRatio',
    'ratio',
    [1000, 10, 10_000],
    'An archive that unpacks to more than this many times its size is refused.',
  ),
});
