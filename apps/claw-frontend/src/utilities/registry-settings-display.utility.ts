import { bareModelKey } from '@claw/shared-utilities/model-match-key';

import { PLATFORM_MODEL_SAVED_GROUP_KEY } from '@/constants/platform-model.constants';
import { RegistrySettingFailure } from '@/enums/registry-setting.enum';
import type { ModelPickerGroup } from '@/types/component.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  RegistrySettingFailureInfo,
  RegistrySettingValue,
} from '@/types/registry-settings.types';
import { decodeModelValue, encodeModelValue } from '@/utilities/model-selector.utility';

/** A stored value as an admin reads it: on/off for a switch, the number or text as it is otherwise. */
export function formatRegistrySettingValue(
  value: RegistrySettingValue,
  t: TranslateFunction,
): string {
  if (typeof value === 'boolean') {
    return t(value ? 'registrySettings.value.on' : 'registrySettings.value.off');
  }
  return String(value);
}

export function formatRegistryTimestamp(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(locale);
}

type SavedLabels = { group: string; tag: string };
type ModelPickerView = { groups: ModelPickerGroup[]; value: string | null };

/**
 * The chat picker's rows with the stored model id selected. A setting holds a bare model id, the picker
 * holds `provider::model`: the id is matched under any spelling. An id the catalogue no longer offers
 * stays visible under its stored name, marked unavailable and not choosable (rule 71, item 7).
 */
export function registryModelPickerView(
  groups: ModelPickerGroup[],
  storedId: string,
  isKnown: boolean,
  labels: SavedLabels,
): ModelPickerView {
  if (storedId === '') {
    return { groups, value: null };
  }
  const wanted = bareModelKey(storedId);
  for (const group of groups) {
    const found = group.options.find(
      (option) => bareModelKey(decodeModelValue(option.value)?.model ?? '') === wanted,
    );
    if (found !== undefined) {
      return { groups, value: found.value };
    }
  }
  const value = encodeModelValue(PLATFORM_MODEL_SAVED_GROUP_KEY, storedId);
  const option = {
    value,
    label: storedId,
    isLocked: isKnown,
    lockedLabel: isKnown ? labels.tag : undefined,
  };
  return {
    groups: [
      { key: PLATFORM_MODEL_SAVED_GROUP_KEY, label: labels.group, options: [option] },
      ...groups,
    ],
    value,
  };
}

/** The model id a picker value stands for; null when it is not a model. */
export function registryModelIdOf(pickerValue: string | null): string | null {
  return pickerValue === null ? null : (decodeModelValue(pickerValue)?.model ?? null);
}

/** The sentence for a refused write: the conflict and permission lines are ours, a refusal is the server's own words. */
export function registryFailureText(
  failure: RegistrySettingFailureInfo,
  t: TranslateFunction,
): string {
  switch (failure.kind) {
    case RegistrySettingFailure.Conflict:
      return t('registrySettings.failure.conflict');
    case RegistrySettingFailure.NotPermitted:
      return t('registrySettings.failure.notPermitted');
    case RegistrySettingFailure.Refused:
      return failure.message === '' ? t('registrySettings.failure.refused') : failure.message;
    default:
      return t('registrySettings.failure.other');
  }
}
