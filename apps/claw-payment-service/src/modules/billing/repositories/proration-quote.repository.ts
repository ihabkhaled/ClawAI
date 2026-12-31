import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type ProrationQuoteStatus } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ProrationQuote, type ProrationQuoteCreateInput } from '../../../generated/prisma';

@Injectable()
export class ProrationQuoteRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: ProrationQuoteCreateInput): Promise<ProrationQuote> {
    return this.prisma.orm.public.ProrationQuote.create(data);
  }

  async findById(id: string): Promise<ProrationQuote | null> {
    return this.prisma.orm.public.ProrationQuote.where({ id }).first();
  }

  // Conditional update on the CURRENT status, so two concurrent confirms cannot
  // both consume the same quote — the second one updates zero rows.
  async consumeIfActive(id: string, active: ProrationQuoteStatus): Promise<number> {
    const result = await this.prisma.orm.public.ProrationQuote.where({
      id,
      status: active,
    }).updateAndCount({ status: 'CONSUMED', consumedAt: new Date() });
    return result;
  }

  async markStatus(id: string, status: ProrationQuoteStatus): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ProrationQuote.where({ id }).updateFirst({ status }),
      'ProrationQuote',
    );
  }
}
