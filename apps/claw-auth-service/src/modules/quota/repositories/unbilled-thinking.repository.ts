import { Injectable } from '@nestjs/common';

import { type Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/** The only reader or writer of `unbilled_thinking_records` (ADR-267). */
@Injectable()
export class UnbilledThinkingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.UnbilledThinkingRecordCreateInput): Promise<void> {
    await this.prisma.unbilledThinkingRecord.create({ data });
  }
}
