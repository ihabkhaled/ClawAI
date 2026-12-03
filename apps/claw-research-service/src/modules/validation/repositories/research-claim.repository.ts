import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { Prisma } from '../../../generated/prisma';

/** Claim graph rows (research engine B5). Pure data access. */
@Injectable()
export class ResearchClaimRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Claims with their evidence edges, all or none. */
  async createClaims(rows: Prisma.ResearchClaimCreateInput[]): Promise<number> {
    const created = await this.prisma.$transaction(
      rows.map((data) => this.prisma.researchClaim.create({ data: withoutNulDeep(data) })),
    );
    return created.length;
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.prisma.researchClaim.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return result.count;
  }
}
