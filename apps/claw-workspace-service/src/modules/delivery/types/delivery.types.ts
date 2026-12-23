import type { FileOrigin, FileProvenance } from '@claw/shared-types';
import type { SettingDefinition, SettingType, SettingValueByType } from '@claw/shared-settings';

import type { FileDeliveryState } from '../../../generated/prisma';
import type { DeliveryChannel } from '../enums/delivery-channel.enum';

/** The part of `CachedSettingsReader` delivery uses. */
export type DeliverySettingsReader = {
  get<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T];
};

export type DeliveryFileInfo = {
  id: string;
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  provenance: FileProvenance;
};

export type DeliveryFile = {
  filename: string;
  mimeType: string;
  content: Buffer;
  provenance: FileProvenance;
};

/** What waits in Redis between the question and the user's yes. Never the bytes or an address. */
export type PendingDelivery = {
  channel: DeliveryChannel;
  fileId: string;
  filename: string;
  sizeBytes: number;
  origin: FileOrigin;
  language: string;
  connectorId: string | null;
  connectorName: string | null;
  /** Absent for a question asked before this field existed, or from a caller without a message. */
  requestId?: string;
  /** When the user was asked, in milliseconds since 1970. */
  preparedAt: number;
};

export type DeliveryPreview = {
  deliveryId: string;
  requiresConfirmation: true;
  channel: DeliveryChannel;
  filename: string;
  sizeBytes: number;
  /** The user's own address, or the name of their own Drive connection. */
  destination: string;
  /** The file came from a media platform: for the user's own use only. */
  platformMedia: boolean;
  expiresInSeconds: number;
};

export type DeliveryOutcome = {
  delivered: true;
  channel: DeliveryChannel;
  filename: string;
  destination: string;
  url: string | null;
};

/** What a card shows after a reload. `state` is null when nothing was sent for this message. */
export type DeliveryReceiptView = {
  state: FileDeliveryState | null;
  destination: string | null;
  url: string | null;
};

export type DeliveryActor = { id: string; email: string };
