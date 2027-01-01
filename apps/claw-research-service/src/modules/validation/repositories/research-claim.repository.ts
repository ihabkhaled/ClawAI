import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchClaimRow } from '../types/research-claim-row.types';

/** Claim graph rows (research engine B5). Pure data access. */
@Injectable()
export class ResearchClaimRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Claims with their evidence edges, all or none. */
  async createClaims(rows: ResearchClaimRow[]): Promise<number> {
    await this.prisma.transaction(async (tx) => {
      for (const { evidence, ...claim } of withoutNulDeep(rows)) {
        // A nested create of no rows throws, so a claim without edges is written alone.
        await tx.orm.public.ResearchClaim.create(
          evidence.length === 0 ? claim : { ...claim, evidence: (edges) => edges.create(evidence) },
        );
      }
    });
    return rows.length;
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.prisma.orm.public.ResearchClaim.where((claim) =>
      claim.createdAt.lt(cutoff),
    ).deleteAndCount();
    return result;
  }
}
