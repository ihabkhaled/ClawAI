import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CreateWebhookDeliveryInput,
  ListWebhookDeliveriesFilters,
} from '../types/webhook-repository.types';
import type { WebhookDelivery, WorkspaceProvider } from '../../../generated/prisma';
import { LISTED_DELIVERY_FIELDS } from '../constants/webhook-delivery.constants';

@Injectable()
export class WebhookDeliveryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateWebhookDeliveryInput): Promise<WebhookDelivery> {
    return this.prisma.orm.public.WebhookDelivery.create({
      connectorId: input.connectorId,
      provider: input.provider,
      externalDeliveryId: input.externalDeliveryId,
      eventType: input.eventType,
      signatureValid: input.signatureValid,
      signature: input.signature,
      rawPayload: input.rawPayload,
      errorMessage: input.errorMessage,
      ipAddress: input.ipAddress,
      bodyBytes: input.bodyBytes,
    });
  }

  async findByExternalId(
    provider: WorkspaceProvider,
    externalDeliveryId: string,
  ): Promise<WebhookDelivery | null> {
    return this.prisma.orm.public.WebhookDelivery.where({ provider, externalDeliveryId }).first();
  }

  async findById(id: string): Promise<WebhookDelivery | null> {
    return this.prisma.orm.public.WebhookDelivery.where({ id }).first();
  }

  /** The admin list: never the raw request bodies (the row shows their size in `bodyBytes`). */
  async list(
    filters: ListWebhookDeliveriesFilters,
  ): Promise<Omit<WebhookDelivery, 'rawPayload'>[]> {
    const { provider, signatureValid, connectorId, cursor } = filters;
    const ordered = this.prisma.orm.public.WebhookDelivery.with(
      optionalFilters({ provider, signatureValid, connectorId }),
    )
      .select(...LISTED_DELIVERY_FIELDS)
      .orderBy([(delivery) => delivery.createdAt.desc(), (delivery) => delivery.id.desc()])
      .limit(filters.limit);
    if (cursor === undefined) return ordered.all();
    // The page starts after the cursor's row; a cursor that names no row gives an empty page.
    const after = await this.prisma.orm.public.WebhookDelivery.where({ id: cursor })
      .select('createdAt', 'id')
      .first();
    return after === null ? [] : ordered.cursor(after).all();
  }

  async markProcessed(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WebhookDelivery.where({ id }).updateFirst({
        processedAt: new Date(),
      }),
      'WebhookDelivery',
    );
  }

  // Post-pack hardening — durable signal for a publish outcome. Called
  // with `failed: true` right after a swallowed RabbitMQ publish error,
  // and with `failed: false` on the next publish for this row that
  // succeeds (e.g. a later replay), clearing the flag back to null.
  async setPublishFailed(id: string, failed: boolean): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WebhookDelivery.where({ id }).updateFirst({
        publishFailedAt: failed ? new Date() : null,
      }),
      'WebhookDelivery',
    );
  }
}
