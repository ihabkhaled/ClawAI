/** Every delivery column but the raw request body: the admin list shows its size, never the bytes. */
export const LISTED_DELIVERY_FIELDS = [
  'id',
  'connectorId',
  'provider',
  'externalDeliveryId',
  'eventType',
  'signatureValid',
  'signature',
  'processedAt',
  'publishFailedAt',
  'errorMessage',
  'ipAddress',
  'bodyBytes',
  'createdAt',
] as const;
