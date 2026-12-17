/** What a provider kind is for (research-service `ProviderKindPurpose`). */
export enum ResearchProviderPurpose {
  SEARCH = 'SEARCH',
}

/** Whether a kind needs a key (research-service `ProviderKeyRequirement`). */
export enum ResearchProviderKeyRequirement {
  REQUIRED = 'REQUIRED',
  OPTIONAL = 'OPTIONAL',
}

/** The kind of value a provider config field holds. */
export enum ResearchProviderConfigFieldType {
  BOOLEAN = 'boolean',
  INTEGER = 'integer',
  STRING = 'string',
  ENUM = 'enum',
  OBJECT = 'object',
}
