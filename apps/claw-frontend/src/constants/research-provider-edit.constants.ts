// These bounds mirror research-service's `updateSearchProviderSchema`; the service stays the judge.
export const RESEARCH_PROVIDER_NAME_MIN = 2; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_NAME_MAX = 80; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_BASE_URL_MAX = 500; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_PRIORITY_MIN = 0; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_PRIORITY_MAX = 1000; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_TIMEOUT_MIN_MS = 1_000; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_TIMEOUT_MAX_MS = 60_000; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_DOMAINS_MAX = 50; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_DOMAIN_MAX_CHARS = 256; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_API_KEY_MAX = 4096; // invariant(wire): the update route rejects values outside this bound
export const RESEARCH_PROVIDER_API_KEY_FIELD = 'apiKey';

/** The server's code when the address moves to another host and no new key came with it. */
export const RESEARCH_PROVIDER_KEY_REQUIRED_CODE = 'SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST';

/** The server's code when the mapping or config is refused (a broken mapping, or a value shaped like a key). */
export const RESEARCH_PROVIDER_CONFIG_INVALID_CODE = 'CONFIG_INVALID';

export const RESEARCH_PROVIDER_STATUS_BAD_REQUEST = 400;
export const RESEARCH_PROVIDER_STATUS_NOT_FOUND = 404;
export const RESEARCH_PROVIDER_STATUS_CONFLICT = 409;

export const RESEARCH_PROVIDER_ERROR_KEYS = {
  nameLength: 'researchProviderEdit.validation.nameLength',
  baseUrl: 'researchProviderEdit.validation.baseUrl',
  apiKey: 'researchProviderEdit.validation.apiKey',
  priority: 'researchProviderEdit.validation.priority',
  timeout: 'researchProviderEdit.validation.timeout',
  domains: 'researchProviderEdit.validation.domains',
  nothingChanged: 'researchProviderEdit.errors.nothingChanged',
  invalid: 'researchProviderEdit.errors.invalid',
  nameTaken: 'researchProviderEdit.errors.nameTaken',
  gone: 'researchProviderEdit.errors.gone',
  saveFailed: 'researchProviderEdit.errors.saveFailed',
  keyForNewHost: 'researchProviderTemplates.errors.keyForNewHost',
  configInvalid: 'researchProviderTemplates.errors.configInvalid',
  mappingJson: 'researchProviderTemplates.errors.mappingJson',
} as const;
export const RESEARCH_PROVIDER_STORED_KEY_MASK = '••••••••';
