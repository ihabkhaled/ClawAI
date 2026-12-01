import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RESEARCH_GOVERNANCE_CONFIG_ID } from '../constants/research-governance.constants';
import type { Prisma, ResearchGovernanceConfig } from '../../../generated/prisma';

@Injectable()
export class ResearchGovernanceConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(): Promise<ResearchGovernanceConfig | null> {
    return this.prisma.researchGovernanceConfig.findUnique({
      where: { id: RESEARCH_GOVERNANCE_CONFIG_ID },
    });
  }

  async upsert(
    data: Omit<Prisma.ResearchGovernanceConfigCreateInput, 'id'>,
  ): Promise<ResearchGovernanceConfig> {
    return this.prisma.researchGovernanceConfig.upsert({
      where: { id: RESEARCH_GOVERNANCE_CONFIG_ID },
      create: { id: RESEARCH_GOVERNANCE_CONFIG_ID, ...data },
      update: data,
    });
  }
}
