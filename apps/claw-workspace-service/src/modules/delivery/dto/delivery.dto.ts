import { Locale } from '@claw/shared-types';
import { z } from 'zod';

import { DELIVERY_FILE_ID_PATTERN } from '../constants/delivery.constants';
import { DeliveryChannel } from '../enums/delivery-channel.enum';

export const deliveryRequestIdSchema = z.string().regex(DELIVERY_FILE_ID_PATTERN);

/** Strict on purpose: there is no recipient field, so nobody else can be named. */
export const prepareDeliverySchema = z.strictObject({
  fileId: z.string().regex(DELIVERY_FILE_ID_PATTERN),
  channel: z.enum(DeliveryChannel),
  connectorId: z.string().regex(DELIVERY_FILE_ID_PATTERN).optional(),
  language: z.enum(Locale).default(Locale.EN),
  /** The chat message that asked. With it, the file goes out once however often its card is used. */
  requestId: deliveryRequestIdSchema.optional(),
});

export const confirmDeliverySchema = z.strictObject({ confirm: z.literal(true) });

export const deliveryIdSchema = z.uuid();

export type PrepareDeliveryDto = z.infer<typeof prepareDeliverySchema>;
export type ConfirmDeliveryDto = z.infer<typeof confirmDeliverySchema>;
