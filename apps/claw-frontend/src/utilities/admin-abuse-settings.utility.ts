import {
  ABUSE_CANONICAL_NUMBER_PATTERN,
  ABUSE_SETTING_ERROR_KEYS,
  ABUSE_SETTING_FIELDS,
  ABUSE_SETTING_GROUPS,
  ABUSE_SWITCH_OFF,
  ABUSE_SWITCH_ON,
  ABUSE_WHOLE_NUMBER_PATTERN,
} from '@/constants/admin-abuse-settings.constants';
import { AbuseSettingKind } from '@/enums/abuse-setting-kind.enum';
import type {
  AbuseSettingChange,
  AbuseSettingError,
  AbuseSettingErrors,
  AbuseSettingField,
  AbuseSettingGroupView,
  AbuseSettingValues,
} from '@/types/admin-abuse.types';
import type { SystemSettingView } from '@/types/admin-security-settings.types';

/** True when the kill switch value reads as ON. Same rule as the service: only the word `true`. */
export function isAbuseSwitchOn(value: string): boolean {
  return normalizeSwitchValue(value) === ABUSE_SWITCH_ON;
}

/** An empty value is the default (ON); any other word but `true` is OFF, as auth-service reads it. */
function normalizeSwitchValue(value: string): string {
  const word = value.trim().toLowerCase();
  if (word.length === 0) {
    return ABUSE_SWITCH_ON;
  }
  return word === ABUSE_SWITCH_ON ? ABUSE_SWITCH_ON : ABUSE_SWITCH_OFF;
}

/**
 * The value as it is stored: a switch as `true` / `false`, a whole number without leading zeros
 * (`060` is `60`), anything else trimmed and left for validation to refuse.
 */
export function normalizeAbuseSettingValue(field: AbuseSettingField, value: string): string {
  if (field.kind === AbuseSettingKind.SWITCH) {
    return normalizeSwitchValue(value);
  }
  const trimmed = value.trim();
  return ABUSE_CANONICAL_NUMBER_PATTERN.test(trimmed) ? String(Number(trimmed)) : trimmed;
}

/**
 * Why a typed value cannot be saved, or null. An empty number is always valid: it clears the row
 * and the service falls back to its default. The bounds are the service's own, which reads
 * anything outside them as the default WITHOUT telling anyone.
 */
export function validateAbuseSetting(
  field: AbuseSettingField,
  value: string,
): AbuseSettingError | null {
  if (field.kind === AbuseSettingKind.SWITCH) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const min = field.min ?? 0;
  const max = field.max ?? Number.MAX_SAFE_INTEGER;
  const parsed = Number(trimmed);
  return ABUSE_WHOLE_NUMBER_PATTERN.test(trimmed) && parsed >= min && parsed <= max
    ? null
    : { key: ABUSE_SETTING_ERROR_KEYS.integer, params: { min, max } };
}

/**
 * The form's starting values from GET /admin/settings. A number is shown as stored (empty = the
 * default applies); the switch is shown as it is in force, so an absent row reads as ON.
 */
export function buildAbuseSettingValues(
  settings: ReadonlyArray<SystemSettingView>,
): AbuseSettingValues {
  const stored = new Map(settings.map((setting) => [setting.key, setting.value]));
  return Object.fromEntries(
    ABUSE_SETTING_FIELDS.map((field) => {
      const raw = stored.get(field.key) ?? '';
      return [field.key, field.kind === AbuseSettingKind.SWITCH ? normalizeSwitchValue(raw) : raw];
    }),
  ) as AbuseSettingValues;
}

/**
 * The PUTs the save button sends: only the fields whose normalised value differs from what the
 * server holds, so an untouched field is never rewritten.
 */
export function collectAbuseSettingChanges(
  baseline: AbuseSettingValues,
  values: AbuseSettingValues,
): AbuseSettingChange[] {
  const changes: AbuseSettingChange[] = [];
  for (const field of ABUSE_SETTING_FIELDS) {
    const next = normalizeAbuseSettingValue(field, values[field.key]);
    if (next !== normalizeAbuseSettingValue(field, baseline[field.key])) {
      changes.push({ key: field.key, value: next });
    }
  }
  return changes;
}

/** Every invalid field with its message; empty when the form can be saved. */
export function validateAbuseSettings(values: AbuseSettingValues): AbuseSettingErrors {
  const errors: AbuseSettingErrors = {};
  for (const field of ABUSE_SETTING_FIELDS) {
    const error = validateAbuseSetting(field, values[field.key]);
    if (error !== null) {
      errors[field.key] = error;
    }
  }
  return errors;
}

/** The page's cards, each with its fields in render order. */
export function groupAbuseSettingFields(): AbuseSettingGroupView[] {
  return ABUSE_SETTING_GROUPS.map((definition) => ({
    definition,
    fields: ABUSE_SETTING_FIELDS.filter((field) => field.group === definition.group),
  }));
}
