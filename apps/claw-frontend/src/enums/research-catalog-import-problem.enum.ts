/** What is wrong with one line of an import before it is sent (the server checks every field again). */
export enum ResearchCatalogImportProblem {
  INVALID_JSON = 'INVALID_JSON',
  NOT_AN_OBJECT = 'NOT_AN_OBJECT',
  DOMAIN_MISSING = 'DOMAIN_MISSING',
  VERDICT_INVALID = 'VERDICT_INVALID',
  DUPLICATE_DOMAIN = 'DUPLICATE_DOMAIN',
  TOO_MANY_LINES = 'TOO_MANY_LINES',
}
