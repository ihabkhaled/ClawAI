import { PLUGIN_SETTING_UNITS } from '@/constants/plugin-installs.constants';
import { PLUGIN_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text/plugin';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';
import type { PluginSettingText } from '@/types/plugin-installs.types';
import type { RegistrySettingLocaleTexts } from '@/types/registry-settings-i18n.types';

const FALLBACK_LOCALE = 'en';

/** The text for a locale, else English, else null. */
function pick(texts: RegistrySettingLocaleTexts | undefined, locale: string): string | null {
  const entries = Object.entries(texts ?? {});
  const found =
    entries.find(([code]) => code === locale)?.[1] ??
    entries.find(([code]) => code === FALLBACK_LOCALE)?.[1];
  return found === undefined || found === '' ? null : found;
}

/** A unit word in the viewer's language, or null when the setting has no unit. */
function unitLabel(key: string, locale: string): string | null {
  const unit = Object.entries(PLUGIN_SETTING_UNITS).find(([name]) => name === key)?.[1];
  if (unit === undefined) {
    return null;
  }
  const texts = Object.entries(REGISTRY_SETTING_UNIT_TRANSLATIONS).find(([en]) => en === unit)?.[1];
  return pick(texts, locale) ?? unit;
}

/** What the plugin admin row shows for one setting key; a field is null when nothing is written for it. */
export function pluginSettingText(key: string, locale: string): PluginSettingText {
  const entry = Object.entries(PLUGIN_SETTING_TEXT).find(([name]) => name === key)?.[1];
  return {
    title: pick(entry?.title, locale),
    description: pick(entry?.description, locale),
    unit: unitLabel(key, locale),
  };
}
