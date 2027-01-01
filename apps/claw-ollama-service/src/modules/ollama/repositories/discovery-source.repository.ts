import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  DiscoverySource,
  DiscoverySourceCreateInput,
  DiscoverySourceUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class DiscoverySourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<DiscoverySource[]> {
    return this.prisma.orm.public.DiscoverySource.orderBy([
      // A boolean has no order of its own in Prisma 8, so it is ordered as 0 and 1.
      (source, { fns }) => fns.raw`${source.isEnabled}::int`.returns('pg/int4@1').desc(),
      (source) => source.name.asc(),
    ]).all();
  }

  async findById(id: string): Promise<DiscoverySource | null> {
    return this.prisma.orm.public.DiscoverySource.where({ id }).first();
  }

  async findByName(name: string): Promise<DiscoverySource | null> {
    return this.prisma.orm.public.DiscoverySource.where({ name }).first();
  }

  async findEnabled(): Promise<DiscoverySource[]> {
    return this.prisma.orm.public.DiscoverySource.where({ isEnabled: true })
      .orderBy((source) => source.name.asc())
      .all();
  }

  async create(data: DiscoverySourceCreateInput): Promise<DiscoverySource> {
    return this.prisma.orm.public.DiscoverySource.create(data);
  }

  async update(id: string, data: DiscoverySourceUpdateInput): Promise<DiscoverySource> {
    return this.prisma.orm.public.DiscoverySource.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'DiscoverySource'));
  }

  async delete(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.DiscoverySource.where({ id }).deleteFirst(),
      'DiscoverySource',
    );
  }

  async updateLastRun(id: string, lastRunAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.DiscoverySource.where({ id }).updateFirst({ lastRunAt }),
      'DiscoverySource',
    );
  }
}
