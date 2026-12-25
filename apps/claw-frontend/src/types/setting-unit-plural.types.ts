/** A unit's forms per language, by plural category; a category not listed uses the general word. */
export type SettingUnitForms = Readonly<
  Record<string, Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>>
>;
