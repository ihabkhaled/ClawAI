import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { Prisma, ResearchCatalogProbe } from '../../../generated/prisma';

@Injectable()
export class CatalogProbeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(rows: Prisma.ResearchCatalogProbeCreateManyInput[]): Promise<number> {
    const result = await this.prisma.researchCatalogProbe.createMany({ data: rows });
    return result.count;
  }

  listForSource(sourceId: string, take: number): Promise<ResearchCatalogProbe[]> {
    return this.prisma.researchCatalogProbe.findMany({
      where: { sourceId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }
}
