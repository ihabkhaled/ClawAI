import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { WorkspaceEvent, WorkspaceEventProcessingStatus } from '../../../generated/prisma';
import type {
  CreateWorkspaceEventInput,
  ListWorkspaceEventFilters,
} from '../types/workspace-event-repository.types';

@Injectable()
export class WorkspaceEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Idempotent create keyed on (provider, idempotencyKey) — the unique
   * index this relies on is defined in contract.prisma. A duplicate insert
   * (same webhook delivery mapped twice, e.g. via manual replay) resolves
   * to the existing row instead of throwing, mirroring
   * WebhookDeliveryRepository's dedupe-by-externalDeliveryId pattern one
   * layer up.
   */
  async createIfNew(
    input: CreateWorkspaceEventInput,
  ): Promise<{ event: WorkspaceEvent; created: boolean }> {
    const existing = await this.prisma.orm.public.WorkspaceEvent.where({
      provider: input.provider,
      idempotencyKey: input.idempotencyKey,
    }).first();
    if (existing !== null) {
      return { event: existing, created: false };
    }
    const event = await this.prisma.orm.public.WorkspaceEvent.create({
      connectorId: input.connectorId,
      provider: input.provider,
      eventType: input.eventType,
      resourceType: input.resourceType,
      resourceExternalId: input.resourceExternalId,
      occurredAt: input.occurredAt,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      payloadHash: input.payloadHash,
      sourceDeliveryId: input.sourceDeliveryId,
    });
    return { event, created: true };
  }

  async markStatus(
    id: string,
    status: WorkspaceEventProcessingStatus,
    processingError: string | null = null,
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WorkspaceEvent.where({ id }).updateFirst({
        processingStatus: status,
        processingError,
      }),
      'WorkspaceEvent',
    );
  }

  async list(filters: ListWorkspaceEventFilters): Promise<WorkspaceEvent[]> {
    const { provider, eventType, connectorId } = filters;
    return this.prisma.orm.public.WorkspaceEvent.with(
      optionalFilters({ provider, eventType, connectorId }),
    )
      .orderBy((event) => event.receivedAt.desc())
      .limit(filters.limit ?? 50)
      .all();
  }
}
