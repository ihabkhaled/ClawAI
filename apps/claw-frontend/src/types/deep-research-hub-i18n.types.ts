/** Copy of the Deep research settings hub and its admin notices (`deepResearchHub.*`), one file per locale. */
export type DeepResearchHubLocaleTranslation = {
  title: string;
  description: string;
  nav: string;
  /** The small mark on the side-menu entry while the feature is off (admins only see it). */
  sidebarOff: string;
  state: { off: string; admins: string; everyone: string };
  availability: {
    title: string;
    current: string;
    off: string;
    offHint: string;
    admins: string;
    adminsHint: string;
    everyone: string;
    everyoneHint: string;
    lowerHint: string;
  };
  readiness: {
    title: string;
    ready: string;
    notReady: string;
    ok: string;
    todo: string;
    unknown: string;
    keys: string;
    models: string;
    worker: string;
    workerNever: string;
    workerDown: string;
    switch: string;
  };
  links: {
    title: string;
    open: string;
    price: string;
    priceValue: string;
    researchSettings: string;
    researchSettingsValue: string;
    models: string;
    modelsValue: string;
    keys: string;
    keysValue: string;
    catalogue: string;
    catalogueValue: string;
    dashboard: string;
    dashboardValue: string;
    plans: string;
    plansValue: string;
  };
  publicSwitch: {
    title: string;
    hint: string;
    label: string;
    saved: string;
    saveFailed: string;
    readOnly: string;
    loadFailed: string;
  };
  movedCard: { title: string; body: string; open: string };
  offNotice: { title: string; body: string; open: string };
  previewNotice: { title: string; body: string; open: string };
  settingsCard: { title: string; description: string; open: string };
  scopes: { label: string };
};
