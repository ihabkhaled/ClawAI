import { Injectable } from '@nestjs/common';

import { LiveChargeKind } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { EnhanceEventRow, NewEnhancement, StoredEnhancement } from '../types/enhance.types';

@Injectable()
export class EnhanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  findEvent(eventId: string): Promise<EnhanceEventRow | null> {
    return this.prisma.orm.public.LiveFeedEvent.where({ id: eventId })
      .select('id', 'runId', 'version', 'startAt', 'endAt', 'title', 'body', 'evidence')
      .first();
  }

  findByRequestId(requestId: string): Promise<StoredEnhancement | null> {
    return this.prisma.orm.public.LiveEnhancement.where({ requestId }).first();
  }

  /**
   * Stores the answer and its ENHANCEMENT charge together. The charge row mirrors what the user's
   * wallet paid through chat-service; it is immutable and keyed by the request, so a replay adds nothing.
   * A charge chat did not confirm is written as owed in the same transaction.
   */
  save(input: NewEnhancement): Promise<StoredEnhancement> {
    return this.prisma.transaction(async (tx) => {
      const row = await tx.orm.public.LiveEnhancement.create({
        userId: input.userId,
        sessionId: input.sessionId,
        eventId: input.eventId,
        eventVersion: input.eventVersion,
        modelId: input.modelId,
        body: input.body,
        costMicroUsd: BigInt(input.costMicroUsd),
        requestId: input.requestId,
      });
      await tx.orm.public.LiveUsageCharge.create({
        idempotencyKey: `enhance:${input.requestId}`,
        userId: input.userId,
        sessionId: input.sessionId,
        runId: input.runId,
        kind: LiveChargeKind.ENHANCEMENT,
        microUsd: BigInt(input.costMicroUsd),
        policyVersion: input.policyVersion,
      });
      if (input.owed !== null) await tx.orm.public.LiveOwedCharge.create(input.owed);
      return row;
    });
  }
}
