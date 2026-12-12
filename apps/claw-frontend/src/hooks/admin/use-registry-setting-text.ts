import { useTranslation } from '@/lib/i18n';
import type { RegistrySettingView } from '@/types/registry-settings.types';
import {
  registryGroupLabel,
  registrySettingText,
  type RegistrySettingText,
} from '@/utilities/registry-settings-text.utility';

/** The title, description and unit of a setting in the viewer's language (server English when untranslated). */
export function useRegistrySettingText(setting: RegistrySettingView): RegistrySettingText {
  const { locale } = useTranslation();
  return registrySettingText(setting, locale);
}

/** A group heading in the viewer's language. */
export function useRegistryGroupLabel(group: string): string {
  const { locale } = useTranslation();
  return registryGroupLabel(group, locale);
}
