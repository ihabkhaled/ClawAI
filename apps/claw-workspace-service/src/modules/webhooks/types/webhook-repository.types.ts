import type { InputJsonValue } from '../../../common/types/database-json.types';
import type { WorkspaceProvider } from '../../../generated/prisma';

export type CreateWebhookDeliveryInput = {
  connectorId: string | null;
  provider: WorkspaceProvider;
  externalDeliveryId: string | null;
  eventType: string | null;
  signatureValid: boolean;
  signature: string | null;
  rawPayload: InputJsonValue;
  errorMessage: string | null;
  ipAddress: string | null;
  bodyBytes: number;
};

export type ListWebhookDeliveriesFilters = {
  provider?: WorkspaceProvider;
  signatureValid?: boolean;
  connectorId?: string;
  limit: number;
  cursor?: string;
};
