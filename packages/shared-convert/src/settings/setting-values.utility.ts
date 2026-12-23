import type { AnySettingDefinition, SettingsRegistry } from '@claw/shared-settings';

import type { SentSettings, SettingValuesOf } from './setting-values.types';

/** The sent value when it is of the right kind, never outside the definition's own bounds. */
function accepted(definition: AnySettingDefinition, sent: number | boolean | undefined): unknown {
  if (typeof sent !== typeof definition.default || Number.isNaN(sent)) {
    return definition.default;
  }
  const isBounded = typeof definition.min === 'number' && typeof definition.max === 'number';
  return typeof sent === 'number' && isBounded
    ? Math.min(Math.max(Math.trunc(sent), definition.min), definition.max)
    : sent;
}

/** Every value of the registry: what was sent, held to its bounds; the default for the rest. */
export function settingValues<R extends SettingsRegistry>(
  registry: R,
  sent: SentSettings = {},
): SettingValuesOf<R> {
  const byKey = new Map(Object.entries(sent));
  return Object.fromEntries(
    Object.entries(registry.settings).map(([name, definition]) => [
      name,
      accepted(definition, byKey.get(definition.key)),
    ]),
  ) as SettingValuesOf<R>;
}
