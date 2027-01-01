import { Injectable } from '@nestjs/common';
import type { ChatMessageContextReceipt } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { bundleToInputJson } from '../../../common/utilities/context-receipt-json.utility';
import type { WriteContextReceiptInput } from '../types/context-receipt.types';

@Injectable()
export class ContextReceiptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(input: WriteContextReceiptInput): Promise<ChatMessageContextReceipt> {
    const payloadJson = bundleToInputJson(input.bundle);
    return this.prisma.orm.public.ChatMessageContextReceipt.upsert({
      create: {
        messageId: input.messageId,
        threadId: input.threadId,
        userId: input.userId,
        payloadJson,
      },
      update: { payloadJson, threadId: input.threadId, userId: input.userId },
      conflictOn: ['messageId'],
    });
  }

  async findByMessageId(messageId: string): Promise<ChatMessageContextReceipt | null> {
    return this.prisma.orm.public.ChatMessageContextReceipt.where({ messageId }).first();
  }

  async findByThreadId(threadId: string, limit = 50): Promise<ChatMessageContextReceipt[]> {
    return this.prisma.orm.public.ChatMessageContextReceipt.where({ threadId })
      .orderBy((receipt) => receipt.createdAt.desc())
      .limit(limit)
      .all();
  }
}
