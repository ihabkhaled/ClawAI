import { SettingAppliesAt, SettingDanger } from '../enums/setting-definition.enum';
import { SettingSource } from '../enums/setting-state.enum';
import type { AnySettingDefinition, SettingValue } from '../types/setting-definition.types';
import type {
  SettingHistoryEntry,
  SettingView,
  SettingViewerCapabilities,
} from '../types/setting-contract.types';
import type { StoredSettingRow } from '../types/setting-reader.types';
import { serializeValue, toWireBound, toWireValue, validateValue } from './setting-value.utility';

const ORPHAN_GROUP = 'orphan';

/** May this caller edit this key? A key with its own `editPermission` needs exactly that permission. */
export function canEditSetting(
  definition: { editPermission?: string },
  capabilities: SettingViewerCapabilities,
): boolean {
  return definition.editPermission === undefined
    ? capabilities.canEdit
    : (capabilities.permissions ?? []).includes(definition.editPermission);
}

/** A confidential value is seen only by someone who may change it. */
export function isHiddenFrom(
  definition: { confidential?: boolean; editPermission?: string },
  capabilities: SettingViewerCapabilities,
): boolean {
  return definition.confidential === true && !canEditSetting(definition, capabilities);
}

/**
 * History as this viewer may read it. For a hidden value the old and new values go, and so does the written
 * reason, which may name the number. Who changed it, when and at which version stay.
 */
export function redactHistory(
  definition: { confidential?: boolean; editPermission?: string } | undefined,
  entries: readonly SettingHistoryEntry[],
  capabilities: SettingViewerCapabilities,
): SettingHistoryEntry[] {
  if (definition === undefined || !isHiddenFrom(definition, capabilities)) {
    return [...entries];
  }
  return entries.map((entry) => ({
    ...entry,
    oldValue: null,
    newValue: null,
    reason: '',
    redacted: true,
  }));
}

function isoTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function effectiveValue(
  definition: AnySettingDefinition,
  row: StoredSettingRow | null | undefined,
): { value: SettingValue; source: SettingSource } {
  if (row === null || row === undefined) {
    return { value: definition.default, source: SettingSource.Default };
  }
  const parsed = validateValue(definition, row.value);
  return parsed.ok
    ? { value: parsed.value, source: SettingSource.Stored }
    : { value: definition.default, source: SettingSource.InvalidStored };
}

/**
 * Builds what the admin API returns for one defined key. A missing row shows the default at
 * version 0; a stored value that fails validation shows the default and says so
 * (`source: invalid_stored`) instead of showing, or clamping, the bad value. A confidential key shown to
 * someone who may not change it carries no value and says `redacted`; `isDefault` and `source` are fixed,
 * so they do not tell whether it was ever set.
 */
export function toSettingView(
  definition: AnySettingDefinition,
  row: StoredSettingRow | null | undefined,
  capabilities: SettingViewerCapabilities,
): SettingView {
  const { value, source } = effectiveValue(definition, row);
  const isDefault =
    source === SettingSource.Default ||
    (source === SettingSource.Stored &&
      serializeValue(value) === serializeValue(definition.default));
  const view: SettingView = {
    key: definition.key,
    type: definition.type,
    value: toWireValue(value),
    default: toWireValue(definition.default),
    min: toWireBound(definition.type, definition.min),
    max: toWireBound(definition.type, definition.max),
    step: toWireBound(definition.type, definition.step),
    options: definition.options === undefined ? null : [...definition.options],
    unit: definition.unit,
    description: definition.description,
    group: definition.group,
    version: row?.version ?? 0,
    updatedAt: row === null || row === undefined ? null : isoTimestamp(row.updatedAt),
    updatedBy: row?.updatedBy ?? null,
    isDefault,
    source,
    danger: definition.danger,
    appliesAt: definition.appliesAt,
    canEdit: canEditSetting(definition, capabilities),
    orphan: false,
    ...(definition.modelRole === undefined ? {} : { modelRole: definition.modelRole }),
  };
  return isHiddenFrom(definition, capabilities)
    ? { ...view, value: '', isDefault: false, source: SettingSource.Stored, redacted: true }
    : view;
}

/** A row with no definition behind it: shown so an admin can see it, never editable. */
export function toOrphanSettingView(row: StoredSettingRow): SettingView {
  return {
    key: row.key,
    type: null,
    value: row.value,
    default: null,
    min: null,
    max: null,
    step: null,
    options: null,
    unit: '',
    description: 'No definition in code: this row is ignored.',
    group: ORPHAN_GROUP,
    version: row.version,
    updatedAt: isoTimestamp(row.updatedAt),
    updatedBy: row.updatedBy,
    isDefault: false,
    source: SettingSource.Stored,
    danger: SettingDanger.None,
    appliesAt: SettingAppliesAt.Live,
    canEdit: false,
    orphan: true,
  };
}
