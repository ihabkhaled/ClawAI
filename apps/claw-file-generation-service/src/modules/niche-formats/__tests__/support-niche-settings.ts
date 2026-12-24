import { nicheFormatSettings } from '../settings/niche-formats.settings';
import type { NicheSettingValues } from '../types/niche.types';

export function defaultNicheSettings(): NicheSettingValues {
  return Object.fromEntries(
    Object.entries(nicheFormatSettings.settings).map(([name, { default: value }]) => [name, value]),
  ) as NicheSettingValues;
}
