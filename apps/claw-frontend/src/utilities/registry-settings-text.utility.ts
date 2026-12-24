import { REGISTRY_SETTING_GROUP_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-group-translations';
import { REGISTRY_SETTING_SCOPE_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-scope-translations';
import { REGISTRY_SETTING_TEXT } from '@/lib/i18n/locales/registry-setting-text-translations';
import { REGISTRY_SETTING_UNIT_TRANSLATIONS } from '@/lib/i18n/locales/registry-setting-unit-translations';
import type {
  RegistrySettingLabelDictionary,
  RegistrySettingLocaleTexts,
} from '@/types/registry-settings-i18n.types';
import type { RegistrySettingView } from '@/types/registry-settings.types';

const SERVER_LANGUAGE = 'en';

/** The text for a locale, or null when there is none (an unknown locale, a missing row or an empty string). */
function textFor(texts: RegistrySettingLocaleTexts | undefined, locale: string): string | null {
  const found = Object.entries(texts ?? {}).find(([code]) => code === locale)?.[1];
  return found === undefined || found === '' ? null : found;
}

/** The server's English wins in English (so an edited server text is never shadowed); another locale uses its translation and falls back to the server text. */
function translated(
  texts: RegistrySettingLocaleTexts | undefined,
  locale: string,
  serverText: string,
): string {
  return locale === SERVER_LANGUAGE ? serverText : (textFor(texts, locale) ?? serverText);
}

function labelFor(
  dictionary: RegistrySettingLabelDictionary,
  serverText: string,
  locale: string,
): string {
  return translated(
    Object.entries(dictionary).find(([en]) => en === serverText)?.[1],
    locale,
    serverText,
  );
}

/** A group heading in the viewer's language; an unknown group keeps the server's text. */
export function registryGroupLabel(group: string, locale: string): string {
  return labelFor(REGISTRY_SETTING_GROUP_TRANSLATIONS, group, locale);
}

/** The name of a settings area in the viewer's language; an unknown scope keeps its code. */
export function registryScopeLabel(scope: string, locale: string): string {
  const texts = Object.entries(REGISTRY_SETTING_SCOPE_TRANSLATIONS).find(
    ([name]) => name === scope,
  );
  return textFor(texts?.[1], locale) ?? scope;
}

/** A unit word in the viewer's language; an unknown unit keeps the server's text. */
export function registryUnitLabel(unit: string, locale: string): string {
  return labelFor(REGISTRY_SETTING_UNIT_TRANSLATIONS, unit, locale);
}

export type RegistrySettingText = {
  /** The human title; the raw key when the key has no title yet. */
  title: string;
  /** True when `title` is a real title, so the key is worth showing as a second, smaller line. */
  hasTitle: boolean;
  description: string;
  unit: string;
};

/** What the row, the facts and the dialogs show for one setting in a locale. Nothing is ever blank: a missing text falls back to the server's. */
export function registrySettingText(
  setting: RegistrySettingView,
  locale: string,
): RegistrySettingText {
  const entry = Object.entries(REGISTRY_SETTING_TEXT).find(([key]) => key === setting.key)?.[1];
  const title = textFor(entry?.title, locale) ?? textFor(entry?.title, SERVER_LANGUAGE);
  return {
    title: title ?? setting.key,
    hasTitle: title !== null,
    description: translated(entry?.description, locale, setting.description),
    unit: registryUnitLabel(setting.unit, locale),
  };
}
