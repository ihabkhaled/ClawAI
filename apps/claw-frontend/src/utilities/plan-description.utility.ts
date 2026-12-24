import { PLAN_DESCRIPTION_TRANSLATIONS } from '@/constants/plan-description-translations.constants';
import type { Locale } from '@/enums/locale.enum';

/**
 * A plan's description in the reader's language. The catalog stores one English sentence per plan; a
 * shipped sentence is translated here, anything else (an admin's own text) is returned unchanged.
 */
export function localizePlanDescription(description: string, locale: Locale): string {
  return PLAN_DESCRIPTION_TRANSLATIONS[description.trim()]?.[locale] ?? description;
}
