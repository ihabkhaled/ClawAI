/** The admin "Edit research provider" dialog and the provider list (research-provider-edit-translations.ts). */
export type ResearchProviderEditLocaleTranslation = {
  title: string;
  description: string;
  edit: string;
  delete: string;
  save: string;
  saving: string;
  apiKey: string;
  apiKeyStoredHint: string;
  apiKeyNoneHint: string;
  enabled: string;
  priority: string;
  priorityHint: string;
  timeout: string;
  allowlist: string;
  blocklist: string;
  domainsHint: string;
  search: string;
  searchPlaceholder: string;
  noMatch: string;
  /** `{ms}` */
  testOk: string;
  testFail: string;
  /** `{name}` */
  deleteTitle: string;
  deleteDescription: string;
  deleteFailed: string;
  validation: {
    nameLength: string;
    baseUrl: string;
    apiKey: string;
    priority: string;
    timeout: string;
    domains: string;
  };
  errors: {
    nothingChanged: string;
    invalid: string;
    nameTaken: string;
    gone: string;
    saveFailed: string;
  };
};
