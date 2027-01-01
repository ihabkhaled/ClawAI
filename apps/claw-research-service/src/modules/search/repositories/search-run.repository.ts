import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  SearchRun,
  SearchRunCreateInput,
  SearchRunUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class SearchRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: SearchRunCreateInput): Promise<SearchRun> {
    return this.prisma.orm.public.SearchRun.create(withoutNulDeep(data));
  }

  async update(id: string, data: SearchRunUpdateInput): Promise<SearchRun> {
    return this.prisma.orm.public.SearchRun.where({ id })
      .updateFirst(withoutNulDeep(data))
      .then((row) => requireRow(row, 'SearchRun'));
  }

  async findById(id: string, userId: string): Promise<SearchRun | null> {
    return this.prisma.orm.public.SearchRun.where({ id, userId }).first();
  }

  async listByUser(userId: string, limit: number): Promise<SearchRun[]> {
    return this.prisma.orm.public.SearchRun.where({ userId })
      .orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }
}
