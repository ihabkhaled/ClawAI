import type { PluralForms, RawPluralForms } from '@/types/plugin-qa-fixes-i18n.types';

/** The dictionary of the collapsed reasoning panel's measured time (see reasoning-duration-translations.ts). */
export type ReasoningDurationTranslation = {
  thoughtFor: PluralForms;
};

/** As a language writes it, before the plural forms it does not distinguish are filled in. */
export type RawReasoningDurationTranslation = {
  thoughtFor: RawPluralForms;
};
