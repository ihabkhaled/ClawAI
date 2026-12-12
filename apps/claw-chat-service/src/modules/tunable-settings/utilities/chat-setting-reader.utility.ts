import { Logger } from '@nestjs/common';
import type {
  CachedSettingsReader,
  SettingDefinition,
  SettingType,
  SettingValueByType,
} from '@claw/shared-settings';

const logger = new Logger('ChatSettingReader');

/**
 * The value of one chat registry key at this moment: the reader's cached value, or the key's default when no reader is
 * wired (a hand-built spec) or the reader fails. Every key chat owns fails to its default (rule 76), so this never
 * throws and a settings problem never stops a turn. Call it where the number is used, never at module load or
 * in a constructor: an admin change must reach the next call without a restart.
 */
export function readChatSetting<T extends SettingType>(
  reader: CachedSettingsReader | undefined,
  definition: SettingDefinition<T>,
): SettingValueByType[T] {
  if (reader === undefined) {
    return definition.default;
  }
  try {
    return reader.get(definition);
  } catch (error: unknown) {
    logger.warn(
      `readChatSetting: ${definition.key} unreadable, serving its default - ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
    return definition.default;
  }
}
