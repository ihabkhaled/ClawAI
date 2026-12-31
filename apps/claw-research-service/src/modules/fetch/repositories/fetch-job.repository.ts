import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { FetchJob, FetchJobCreateInput, FetchJobUpdateInput } from '../../../generated/prisma';

@Injectable()
export class FetchJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: FetchJobCreateInput): Promise<FetchJob> {
    return this.prisma.orm.public.FetchJob.create(withoutNulDeep(data));
  }

  async update(id: string, data: FetchJobUpdateInput): Promise<FetchJob> {
    return this.prisma.orm.public.FetchJob.where({ id })
      .updateFirst(withoutNulDeep(data))
      .then((row) => requireRow(row, 'FetchJob'));
  }

  async findById(id: string, userId: string): Promise<FetchJob | null> {
    return this.prisma.orm.public.FetchJob.where({ id, userId }).first();
  }

  /** The job list: never the fetched page text (32k characters each); one job carries its own. */
  async listByUser(userId: string, limit: number): Promise<Omit<FetchJob, 'content'>[]> {
    return this.prisma.orm.public.FetchJob.where({ userId })
      .select(
        'id',
        'userId',
        'url',
        'finalUrl',
        'status',
        'httpStatus',
        'mimeType',
        'byteSize',
        'title',
        'links',
        'cacheHit',
        'latencyMs',
        'errorMessage',
        'servedBy',
        'archivedAt',
        'startedAt',
        'completedAt',
      )
      .orderBy((job) => job.startedAt.desc())
      .limit(limit)
      .all();
  }

  /** One bounded step of the retention sweep: up to `limit` records that started before `cutoff`. Returns how many went. */
  async deleteStartedBeforeBatch(cutoff: Date, limit: number): Promise<number> {
    const rows = await this.prisma.orm.public.FetchJob.where((job) => job.startedAt.lt(cutoff))
      .select('id')
      .orderBy((job) => job.startedAt.asc())
      .limit(limit)
      .all();
    if (rows.length === 0) {
      return 0;
    }
    const result = await this.prisma.orm.public.FetchJob.where((job) =>
      job.id.in(rows.map((row) => row.id)),
    ).deleteAndCount();
    return result;
  }
}
