import { Injectable } from '@nestjs/common';
import type { MemoryAuditLog } from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { JSON_NULL } from '../../../common/constants/json.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { WriteAuditLogData } from '../types/memory-audit.types';

@Injectable()
export class MemoryAuditLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async write(data: WriteAuditLogData): Promise<MemoryAuditLog> {
    return this.prisma.orm.public.MemoryAuditLog.create({
      userId: data.userId,
      memoryId: data.memoryId ?? null,
      action: data.action,
      actor: data.actor,
      details:
        data.details === undefined || data.details === null
          ? JSON_NULL
          : (data.details as InputJsonValue),
    });
  }

  async findByMemoryId(memoryId: string, limit = 100): Promise<MemoryAuditLog[]> {
    return this.prisma.orm.public.MemoryAuditLog.where({ memoryId })
      .orderBy((log) => log.createdAt.desc())
      .limit(limit)
      .all();
  }

  async findByUserId(userId: string, limit = 100): Promise<MemoryAuditLog[]> {
    return this.prisma.orm.public.MemoryAuditLog.where({ userId })
      .orderBy((log) => log.createdAt.desc())
      .limit(limit)
      .all();
  }
}
