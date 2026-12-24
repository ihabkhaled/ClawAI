import type { SeedRow, SettingsDrift } from '../types/setting-store.types';
import type { AnySettingDefinition, SettingsRegistry } from '../types/setting-definition.types';
import type { StoredSettingRow } from '../types/setting-reader.types';
import { hashSettingText } from './setting-hash.utility';
import { serializeValue } from './setting-value.utility';

/** Hash of a definition's default, as stored beside a seeded row. */
export function defaultHashOf(definition: AnySettingDefinition): string {
  return hashSettingText(serializeValue(definition.default));
}

/**
 * The rows a boot-time seed must insert: one per definition with no row yet, holding the
 * default. Pure; it never reads or writes the store and never touches an existing row.
 */
export function planSeed(registry: SettingsRegistry, existingKeys: Iterable<string>): SeedRow[] {
  const existing = new Set(existingKeys);
  return registry.definitions
    .filter((definition) => !existing.has(definition.key))
    .map((definition) => ({
      key: definition.key,
      value: serializeValue(definition.default),
      defaultHash: defaultHashOf(definition),
    }));
}

/**
 * What changed under the table since it was seeded: rows with no definition (a setting that
 * was removed from code), and rows that still hold the OLD default after the registry default
 * moved. A row an admin changed is not drift, so it is never listed.
 */
export function describeDrift(
  registry: SettingsRegistry,
  rows: readonly StoredSettingRow[],
): SettingsDrift {
  const prefixes = registry.scopes.map((scope) => `${scope}.`);
  const drift: SettingsDrift = { orphans: [], defaultChanged: [] };
  const owned = rows.filter(({ key }) => prefixes.some((prefix) => key.startsWith(prefix)));
  for (const row of owned) {
    const definition = registry.get(row.key);
    if (definition === undefined) {
      drift.orphans.push(row.key);
      continue;
    }
    const newHash = defaultHashOf(definition);
    const stillOldDefault =
      row.defaultHash !== null &&
      row.defaultHash !== newHash &&
      hashSettingText(row.value) === row.defaultHash;
    if (stillOldDefault && row.defaultHash !== null) {
      drift.defaultChanged.push({
        key: row.key,
        storedValue: row.value,
        oldHash: row.defaultHash,
        newHash,
        newDefault: serializeValue(definition.default),
      });
    }
  }
  return drift;
}
