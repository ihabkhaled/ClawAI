import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type FileDeliveryRecord } from '../../../generated/prisma';
import { type FileDeliveryRecordInput } from '../types/file-delivery-record.types';

// Pure data access for the file_delivery_records table. Never throws — callers
// (services) decide how to surface errors. `createMany` is used by the dual-
// write window in ParallelExecutionManager; `findByMessageId` powers the new
// GET /chat-messages/:id/file-delivery endpoint.
@Injectable()
export class FileDeliveryRecordRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(records: FileDeliveryRecordInput[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    await this.prisma.orm.public.FileDeliveryRecord.createAndCount(records, { onConflict: 'skip' });
  }

  async findByMessageId(messageId: string): Promise<FileDeliveryRecord[]> {
    return this.prisma.orm.public.FileDeliveryRecord.where({ messageId })
      .orderBy((record) => record.createdAt.asc())
      .all();
  }

  async findByThreadId(threadId: string, limit: number): Promise<FileDeliveryRecord[]> {
    return this.prisma.orm.public.FileDeliveryRecord.where({ threadId })
      .orderBy((record) => record.createdAt.desc())
      .limit(limit)
      .all();
  }

  async deleteByMessageId(messageId: string): Promise<void> {
    await this.prisma.orm.public.FileDeliveryRecord.where({ messageId }).deleteAndCount();
  }
}
