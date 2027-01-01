/** The server columns of the admin queue. The credential is read for its id only, never its secret. */
export const QUEUE_COLUMNS = [
  'id',
  'slug',
  'name',
  'ownerUserId',
  'url',
  'urlHost',
  'authKind',
  'status',
  'serverInfo',
  'toolsHash',
  'createdAt',
  'decidedBy',
  'decidedAt',
  'decisionReason',
] as const;
