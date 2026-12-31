import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ResearchRun,
  ResearchRunCreateInput,
  ResearchRunUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class ResearchRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: ResearchRunCreateInput): Promise<ResearchRun> {
    return this.prisma.orm.public.ResearchRun.create(withoutNulDeep(data));
  }

  async update(id: string, data: ResearchRunUpdateInput): Promise<ResearchRun> {
    return this.prisma.orm.public.ResearchRun.where({ id })
      .updateFirst(withoutNulDeep(data))
      .then((row) => requireRow(row, 'ResearchRun'));
  }

  async findById(id: string, userId: string): Promise<ResearchRun | null> {
    return this.prisma.orm.public.ResearchRun.where({ id, userId }).first();
  }

  async listByUser(userId: string, limit: number): Promise<ResearchRun[]> {
    return this.prisma.orm.public.ResearchRun.where({ userId })
      .orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }
}
