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
  fact: { value: string; default: string; range: string; rangeValue: string; version: string };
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
