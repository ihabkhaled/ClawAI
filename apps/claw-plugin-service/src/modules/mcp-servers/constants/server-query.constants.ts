/** The server columns an owner read takes. */
export const SERVER_COLUMNS = [
  'id',
  'ownerUserId',
  'slug',
  'name',
  'url',
  'urlHost',
  'authKind',
  'status',
  'serverInfo',
  'toolsHash',
  'lastCheckedAt',
  'lastErrorCode',
  'failureCount',
  'breakerOpenedAt',
  'createdAt',
  'updatedAt',
] as const;

/** The credential is read for its kind and age only, never its secret. */
export const SERVER_CREDENTIAL_COLUMNS = ['kind', 'updatedAt'] as const;

export const SERVER_TOOL_COLUMNS = [
  'name',
  'localName',
  'description',
  'inputSchema',
  'schemaHash',
  'riskLevel',
  'enabled',
  'consentGranted',
] as const;
