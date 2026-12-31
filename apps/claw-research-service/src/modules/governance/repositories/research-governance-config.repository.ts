import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RESEARCH_GOVERNANCE_CONFIG_ID } from '../constants/research-governance.constants';
import type {
  ResearchGovernanceConfig,
  ResearchGovernanceConfigCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class ResearchGovernanceConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(): Promise<ResearchGovernanceConfig | null> {
    return this.prisma.orm.public.ResearchGovernanceConfig.where({
      id: RESEARCH_GOVERNANCE_CONFIG_ID,
    }).first();
  }

  async upsert(
    data: Omit<ResearchGovernanceConfigCreateInput, 'id'>,
  ): Promise<ResearchGovernanceConfig> {
    return this.prisma.orm.public.ResearchGovernanceConfig.upsert({
      create: { id: RESEARCH_GOVERNANCE_CONFIG_ID, ...data },
      update: data,
      conflictOn: ['id'],
    });
  }
}
