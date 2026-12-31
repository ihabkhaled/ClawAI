import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchPublicArtifact } from '../../../generated/prisma';
import type { DeepReuseEntry } from '../types/deep-reuse.types';

/** Public research kept for later jobs. The table has no owner, job, topic or text column. */
@Injectable()
export class ResearchPublicArtifactRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(matchKey: string, sources: DeepReuseEntry[], collectedAt: Date): Promise<void> {
    await this.prisma.researchPublicArtifact.upsert({
      where: { matchKey },
      create: { matchKey, sources, collectedAt },
      update: { sources, collectedAt },
    });
  }

  async findFresh(matchKey: string, since: Date): Promise<ResearchPublicArtifact | null> {
    return this.prisma.researchPublicArtifact.findFirst({
      where: { matchKey, collectedAt: { gte: since } },
    });
  }

  async deleteOlderThan(before: Date): Promise<number> {
    const result = await this.prisma.researchPublicArtifact.deleteMany({
      where: { collectedAt: { lt: before } },
    });
    return result.count;
  }
}
