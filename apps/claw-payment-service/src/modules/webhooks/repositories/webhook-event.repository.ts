import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { WebhookEventStatus } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { WebhookEvent } from '../../../generated/prisma';
import type { RecordWebhookData } from '../types/webhook-repository.types';

// Pure data access for inbound gateway webhooks.
//
// The row is written BEFORE any business state changes, so a replay is caught
// by the (gateway, providerEventId) unique index rather than by hoping every
// downstream handler happens to be idempotent.
@Injectable()
export class WebhookEventRepository {
  private readonly logger = new Logger(WebhookEventRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  // Claims an event id. Returns null when the gateway has sent this event
  // before — the caller treats that as a duplicate and does nothing further.
  //
  // `createMany` with skipDuplicates lets the database arbitrate: two replicas
  // receiving the same retry concurrently cannot both win.
  async claim(data: RecordWebhookData): Promise<WebhookEvent | null> {
    this.logger.debug(`claim: gateway=${data.gateway} type=${data.eventType}`);
    const result = await this.prisma.orm.public.WebhookEvent.createAndCount(
      [{ ...data, status: WebhookEventStatus.RECEIVED }],
      { onConflict: 'skip' },
    );
    if (result === 0) {
      this.logger.warn(
        `claim: duplicate webhook gateway=${data.gateway} type=${data.eventType} — ignored`,
      );
      return null;
    }
    return this.findByProviderEventId(data.gateway, data.providerEventId);
  }

  async findByProviderEventId(
    gateway: string,
    providerEventId: string,
  ): Promise<WebhookEvent | null> {
    this.logger.debug(`findByProviderEventId: gateway=${gateway}`);
    return this.prisma.orm.public.WebhookEvent.where({ gateway, providerEventId }).first();
  }

  async markProcessing(id: string): Promise<WebhookEvent> {
    this.logger.debug(`markProcessing: ${id}`);
    return this.prisma.orm.public.WebhookEvent.where({ id })
      .updateFirst((event, { fns }) => ({
        status: WebhookEventStatus.PROCESSING,
        attempts: fns.add(event.attempts, 1),
      }))
      .then((row) => requireRow(row, 'WebhookEvent'));
  }

  async markProcessed(
    id: string,
    relatedSubscriptionId: string | null,
    relatedTransactionId: string | null,
  ): Promise<WebhookEvent> {
    this.logger.debug(`markProcessed: ${id}`);
    return this.prisma.orm.public.WebhookEvent.where({ id })
      .updateFirst({
        status: WebhookEventStatus.PROCESSED,
        processedAt: new Date(),
        relatedSubscriptionId,
        relatedTransactionId,
      })
      .then((row) => requireRow(row, 'WebhookEvent'));
  }

  // `errorCode` is a stable machine code. A provider error body must never
  // reach this column.
  async markFailed(id: string, errorCode: string): Promise<WebhookEvent> {
    this.logger.error(`markFailed: ${id} code=${errorCode}`);
    return this.prisma.orm.public.WebhookEvent.where({ id })
      .updateFirst({ status: WebhookEventStatus.FAILED, errorCode })
      .then((row) => requireRow(row, 'WebhookEvent'));
  }

  async markIgnored(id: string): Promise<WebhookEvent> {
    this.logger.debug(`markIgnored: ${id}`);
    return this.prisma.orm.public.WebhookEvent.where({ id })
      .updateFirst({ status: WebhookEventStatus.IGNORED, processedAt: new Date() })
      .then((row) => requireRow(row, 'WebhookEvent'));
  }

  // Records a rejected signature. Written even though nothing is processed, so
  // a forgery attempt is visible to the security dashboard rather than silent.
  async recordInvalidSignature(data: RecordWebhookData): Promise<void> {
    this.logger.error(`recordInvalidSignature: gateway=${data.gateway} type=${data.eventType}`);
    await this.prisma.orm.public.WebhookEvent.createAndCount(
      [{ ...data, signatureValid: false, status: WebhookEventStatus.SIGNATURE_INVALID }],
      { onConflict: 'skip' },
    );
  }

  // Verified-but-unprocessed events, for the reconciliation sweep.
  async findRetryable(maxAttempts: number, limit: number): Promise<WebhookEvent[]> {
    this.logger.debug(`findRetryable: maxAttempts=${String(maxAttempts)}`);
    return this.prisma.orm.public.WebhookEvent.where({
      status: WebhookEventStatus.FAILED,
      signatureValid: true,
    })
      .where((event) => event.attempts.lt(maxAttempts))
      .orderBy((event) => event.receivedAt.asc())
      .limit(limit)
      .all();
  }

  async countByStatus(status: WebhookEventStatus): Promise<number> {
    this.logger.debug(`countByStatus: ${status}`);
    return this.prisma.orm.public.WebhookEvent.where({ status })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
