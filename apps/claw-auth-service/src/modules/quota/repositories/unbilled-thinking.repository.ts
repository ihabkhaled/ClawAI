import { Injectable } from '@nestjs/common';

import { type UnbilledThinkingRecordCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/** The only reader or writer of `unbilled_thinking_records` (ADR-267). */
@Injectable()
export class UnbilledThinkingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: UnbilledThinkingRecordCreateInput): Promise<void> {
    await this.prisma.orm.public.UnbilledThinkingRecord.create(data);
  }
}
