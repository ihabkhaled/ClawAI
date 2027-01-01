import { and, optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CreateQueueRowInput,
  ListQueueFilters,
  UpdateStatusExtra,
} from '../types/ai-action-policy.types';
import type {
  AiActionApprovalQueue,
  AiActionApprovalQueueUpdateInput,
  AiActionQueueStatus,
} from '../../../generated/prisma';

@Injectable()
export class AiActionApprovalQueueRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateQueueRowInput): Promise<AiActionApprovalQueue> {
    return this.prisma.orm.public.AiActionApprovalQueue.create({
      userId: input.userId,
      connectorId: input.connectorId,
      actionKind: input.actionKind,
      provider: input.provider,
      status: input.status,
      draftPayload: input.draftPayload,
      riskLabel: input.riskLabel,
      riskScore: input.riskScore,
      riskReasons: input.riskReasons,
      matchedPolicyId: input.matchedPolicyId,
      matchedPolicyName: input.matchedPolicyName,
      generatedBy: input.generatedBy,
      sourceObjectId: input.sourceObjectId,
      expiresAt: input.expiresAt,
      statusChangedAt: new Date(),
      rejectionReason: input.rejectionReason ?? null,
    });
  }

  async findById(id: string): Promise<AiActionApprovalQueue | null> {
    return this.prisma.orm.public.AiActionApprovalQueue.where({ id }).first();
  }

  async findByIdAndUser(id: string, userId: string): Promise<AiActionApprovalQueue | null> {
    return this.prisma.orm.public.AiActionApprovalQueue.where({ id, userId }).first();
  }

  async list(filters: ListQueueFilters): Promise<AiActionApprovalQueue[]> {
    const { userId, status, provider, actionKind, riskLabel, cursor } = filters;
    const ordered = this.prisma.orm.public.AiActionApprovalQueue.with(
      optionalFilters({ userId, status, provider, actionKind, riskLabel }),
    )
      .orderBy([(queue) => queue.createdAt.desc(), (queue) => queue.id.desc()])
      .limit(filters.limit);
    if (cursor === undefined) return ordered.all();
    // The page starts after the cursor's row; a cursor that names no row gives an empty page.
    const after = await this.prisma.orm.public.AiActionApprovalQueue.where({ id: cursor })
      .select('createdAt', 'id')
      .first();
    return after === null ? [] : ordered.cursor(after).all();
  }

  async updateStatus(
    id: string,
    status: AiActionQueueStatus,
    extra?: UpdateStatusExtra,
  ): Promise<AiActionApprovalQueue> {
    const data: AiActionApprovalQueueUpdateInput = {
      status,
      statusChangedAt: new Date(),
    };
    if (extra?.editedPayload !== undefined) data.editedPayload = extra.editedPayload;
    if (extra?.rejectionReason !== undefined) data.rejectionReason = extra.rejectionReason;
    if (extra?.errorMessage !== undefined) data.errorMessage = extra.errorMessage;
    if (extra?.workspaceActionId !== undefined) data.workspaceActionId = extra.workspaceActionId;
    return this.prisma.orm.public.AiActionApprovalQueue.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'AiActionApprovalQueue'));
  }

  async findExpired(now: Date, limit: number): Promise<AiActionApprovalQueue[]> {
    return this.prisma.orm.public.AiActionApprovalQueue.where((queue) =>
      and(queue.status.in(['PENDING_APPROVAL']), queue.expiresAt.lt(now)),
    )
      .orderBy((queue) => queue.expiresAt.asc())
      .limit(limit)
      .all();
  }

  async existsActiveForSourceAndKind(
    userId: string,
    sourceObjectId: string,
    actionKind: string,
  ): Promise<boolean> {
    const found = await this.prisma.orm.public.AiActionApprovalQueue.where({
      userId,
      sourceObjectId,
      actionKind,
    })
      .where((queue) =>
        queue.status.in(['PENDING_APPROVAL', 'AUTO_APPROVED', 'APPROVED', 'EXECUTING']),
      )
      .select('id')
      .first();
    return found !== null;
  }
}
