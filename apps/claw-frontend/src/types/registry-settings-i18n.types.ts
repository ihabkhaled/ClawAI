import type { Locale } from '@/enums/locale.enum';

/** `registrySettings.*`: the generic admin settings page (ADR-295). `{min}`, `{max}`, `{key}`, `{value}`, `{from}`, `{to}`, `{actor}`, `{version}`, `{scope}` are filled in at run time. */
export type RegistrySettingsSectionTranslation = {
  title: string;
  description: string;
  loading: string;
  loadFailed: string;
  empty: string;
  unknownScope: string;
  readOnly: string;
  ungrouped: string;
  unsupported: string;
  saved: string;
  resetDone: string;
  value: { on: string; off: string };
  badge: { default: string; custom: string; orphan: string };
  danger: { none: string; caution: string; dangerous: string };
  appliesAt: { live: string; nextRun: string };
  fact: {
    value: string;
    default: string;
    range: string;
    rangeValue: string;
    version: string;
    hidden: string;
  };
  action: { edit: string; reset: string; history: string; save: string };
  form: {
    value: string;
    reason: string;
    reasonPlaceholder: string;
    reasonRequired: string;
    model: string;
  };
  issue: {
    empty: string;
    notANumber: string;
    notWhole: string;
    belowMin: string;
    aboveMax: string;
    notAnOption: string;
  };
  failure: {
    conflict: string;
    notPermitted: string;
    refused: string;
    other: string;
    reload: string;
  };
  confirm: { title: string; dangerous: string; caution: string; confirm: string };
  reset: { title: string; description: string; confirm: string };
  history: {
    title: string;
    loading: string;
    failed: string;
    empty: string;
    update: string;
    reset: string;
    change: string;
    none: string;
    by: string;
  };
};

export type RegistrySettingsLocaleTranslation = {
  navigationLabel: string;
  section: RegistrySettingsSectionTranslation;
};

/** One text in every locale the product ships. */
export type RegistrySettingLocaleTexts = Record<Locale, string>;

/** What the page shows for one registered setting key: a human title and a description, in every locale. `en` is the server's own English and the guard keeps it in step. */
export type RegistrySettingTextEntry = {
  title: RegistrySettingLocaleTexts;
  description: RegistrySettingLocaleTexts;
};

/** Setting key (`auth.refreshReuseGraceMs`) to its texts. One block per service scope. */
export type RegistrySettingTextDictionary = Record<string, RegistrySettingTextEntry>;

/** A group heading or a unit word (`Sessions`, `ms`) to its translations. Keyed by the server's English text. */
export type RegistrySettingLabelDictionary = Record<string, RegistrySettingLocaleTexts>;
