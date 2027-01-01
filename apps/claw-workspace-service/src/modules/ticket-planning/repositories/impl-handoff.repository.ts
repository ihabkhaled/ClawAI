import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ImplPromptHandoff,
  ImplPromptHandoffMode,
  ImplPromptHandoffStatus,
} from '../../../generated/prisma';

@Injectable()
export class ImplHandoffRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: {
    sourceQueueId: string;
    userId: string;
    mode: ImplPromptHandoffMode;
    briefSnippet: string;
  }): Promise<ImplPromptHandoff> {
    return this.prisma.orm.public.ImplPromptHandoff.create({
      sourceQueueId: input.sourceQueueId,
      userId: input.userId,
      mode: input.mode,
      briefSnippet: input.briefSnippet,
    });
  }

  async markDelivered(
    id: string,
    fields: { targetThreadId?: string; targetTerminalCommandId?: string },
  ): Promise<ImplPromptHandoff> {
    return this.prisma.orm.public.ImplPromptHandoff.where({ id })
      .updateFirst({
        status: 'DELIVERED',
        targetThreadId: fields.targetThreadId,
        targetTerminalCommandId: fields.targetTerminalCommandId,
        deliveredAt: new Date(),
        errorMessage: null,
      })
      .then((row) => requireRow(row, 'ImplPromptHandoff'));
  }

  async markFailed(id: string, errorMessage: string): Promise<ImplPromptHandoff> {
    return this.prisma.orm.public.ImplPromptHandoff.where({ id })
      .updateFirst({ status: 'FAILED', errorMessage })
      .then((row) => requireRow(row, 'ImplPromptHandoff'));
  }

  async findById(id: string): Promise<ImplPromptHandoff | null> {
    return this.prisma.orm.public.ImplPromptHandoff.where({ id }).first();
  }

  async listForUser(
    userId: string,
    statusFilter: ImplPromptHandoffStatus | undefined,
    limit: number,
  ): Promise<ImplPromptHandoff[]> {
    return this.prisma.orm.public.ImplPromptHandoff.where({ userId })
      .with((query) => (statusFilter !== undefined ? query.where({ status: statusFilter }) : query))
      .orderBy((handoff) => handoff.createdAt.desc())
      .limit(Math.min(100, Math.max(1, limit)))
      .all();
  }
}
