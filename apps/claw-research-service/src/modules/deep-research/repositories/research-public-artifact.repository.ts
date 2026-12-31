import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchPublicArtifact } from '../../../generated/prisma';
import type { DeepReuseEntry } from '../types/deep-reuse.types';

/** Public research kept for later jobs. The table has no owner, job, topic or text column. */
@Injectable()
export class ResearchPublicArtifactRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(matchKey: string, sources: DeepReuseEntry[], collectedAt: Date): Promise<void> {
    await this.prisma.orm.public.ResearchPublicArtifact.upsert({
      create: { matchKey, sources, collectedAt },
      update: { sources, collectedAt },
      conflictOn: ['matchKey'],
    });
  }

  async findFresh(matchKey: string, since: Date): Promise<ResearchPublicArtifact | null> {
    return this.prisma.orm.public.ResearchPublicArtifact.where({ matchKey })
      .where((artifact) => artifact.collectedAt.gte(since))
      .first();
  }

  async deleteOlderThan(before: Date): Promise<number> {
    const result = await this.prisma.orm.public.ResearchPublicArtifact.where((artifact) =>
      artifact.collectedAt.lt(before),
    ).deleteAndCount();
    return result;
  }
}
