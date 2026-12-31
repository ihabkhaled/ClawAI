import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ResearchPlatform,
  ResearchPlatformCreateInput,
  ResearchPlatformUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class ResearchPlatformRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ResearchPlatform[]> {
    return this.prisma.orm.public.ResearchPlatform.orderBy([
      (platform) => platform.category.asc(),
      (platform) => platform.priority.asc(),
      (platform) => platform.slug.asc(),
    ]).all();
  }

  /** Every enabled platform, lowest priority first (one query per platform run). */
  async findEnabled(): Promise<ResearchPlatform[]> {
    return this.prisma.orm.public.ResearchPlatform.where({ enabled: true })
      .orderBy([(platform) => platform.priority.asc(), (platform) => platform.slug.asc()])
      .all();
  }

  async findById(id: string): Promise<ResearchPlatform | null> {
    return this.prisma.orm.public.ResearchPlatform.where({ id }).first();
  }

  async findBySlug(slug: string): Promise<ResearchPlatform | null> {
    return this.prisma.orm.public.ResearchPlatform.where({ slug }).first();
  }

  async listSlugs(): Promise<string[]> {
    const rows = await this.prisma.orm.public.ResearchPlatform.select('slug').all();
    return rows.map((row) => row.slug);
  }

  async create(data: ResearchPlatformCreateInput): Promise<ResearchPlatform> {
    return this.prisma.orm.public.ResearchPlatform.create(data);
  }

  /** Inserts rows whose slug is new; an existing slug is skipped, never updated. */
  async createMissing(rows: ResearchPlatformCreateInput[]): Promise<number> {
    const result = await this.prisma.orm.public.ResearchPlatform.createAndCount(rows, {
      onConflict: 'skip',
    });
    return result;
  }

  async update(id: string, data: ResearchPlatformUpdateInput): Promise<ResearchPlatform> {
    return this.prisma.orm.public.ResearchPlatform.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'ResearchPlatform'));
  }

  async delete(id: string): Promise<ResearchPlatform> {
    return this.prisma.orm.public.ResearchPlatform.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ResearchPlatform'));
  }
}
