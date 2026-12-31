import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ResearchCatalogProbe,
  ResearchCatalogProbeCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class CatalogProbeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(rows: ResearchCatalogProbeCreateInput[]): Promise<number> {
    const result = await this.prisma.orm.public.ResearchCatalogProbe.createAndCount(rows);
    return result;
  }

  async listForSource(sourceId: string, take: number): Promise<ResearchCatalogProbe[]> {
    return this.prisma.orm.public.ResearchCatalogProbe.where({ sourceId })
      .orderBy((probe) => probe.createdAt.desc())
      .limit(take)
      .all();
  }
}
