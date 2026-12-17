/** The admin "add a search provider from a template" screens (research-provider-template-translations.ts). */
export type ResearchProviderTemplateLocaleTranslation = {
  addFromTemplate: string;
  vendorKey: string;
  dialogTitle: string;
  dialogDescription: string;
  template: string;
  templatePlaceholder: string;
  name: string;
  engine: string;
  apiKey: string;
  apiKeyHint: string;
  noKeyNeeded: string;
  advanced: string;
  baseUrl: string;
  priority: string;
  timeoutMs: string;
  costPerCall: string;
  allowlist: string;
  blocklist: string;
  domainsHint: string;
  mapping: string;
  mappingHint: string;
  save: string;
  saving: string;
  close: string;
  tryButton: string;
  trying: string;
  /** `{query}` */
  tryTitle: string;
  /** `{ms}` */
  tryOk: string;
  tryFail: string;
  tryEmpty: string;
  trySampleLabel: string;
  trySampleHint: string;
  vendorTitle: string;
  vendorDescription: string;
  vendor: string;
  vendorApiKey: string;
  enableDefaults: string;
  /** `{count}` */
  vendorSaved: string;
  duplicate: string;
  /** `{name}` */
  duplicateTitle: string;
  duplicateName: string;
  duplicateHint: string;
  archiveDescription: string;
  /** `{names}` */
  archiveShared: string;
  archiveOnly: string;
  clearCredit: string;
  outOfCredit: string;
  needsKey: string;
  colState: string;
  colKey: string;
  colScope: string;
  colCost: string;
  stateOn: string;
  stateOff: string;
  /** `{name}` */
  switchOn: string;
  /** `{name}` */
  switchOff: string;
  scopeChat: string;
  scopeDeep: string;
  vendorFilter: string;
  vendorAll: string;
  vendorNone: string;
  vendorsHeading: string;
  /** `{vendor}`, `{stored}`, `{total}` */
  vendorKeyState: string;
  /** `{vendor}` */
  vendorSetKey: string;
  mappingEditHint: string;
  description: string;
  templatesButton: string;
  templatesTitle: string;
  templatesDescription: string;
  templateSystem: string;
  templateEditTitle: string;
  templateEditDescription: string;
  templateConfig: string;
  templateConfigHint: string;
  errors: {
    configInvalid: string;
    templateFields: string;
    templateGone: string;
    nothingChanged: string;
    nameTaken: string;
    invalid: string;
    failed: string;
    mappingJson: string;
    keyForNewHost: string;
  };
};
