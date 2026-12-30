import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

import type { ResearchDisclosureConsent } from '../../../generated/prisma';
import type { DeepDisclosureRecordInput } from '../types/deep-disclosure.types';

/** Consent records. They hold no text, and they stay when the job is removed. */
@Injectable()
export class ResearchDisclosureConsentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: DeepDisclosureRecordInput): Promise<void> {
    await this.prisma.researchDisclosureConsent.create({ data: input });
  }

  /** The newest consent of this owner for this job that was not withdrawn. */
  findActive(jobId: string, userId: string): Promise<ResearchDisclosureConsent | null> {
    return this.prisma.researchDisclosureConsent.findFirst({
      where: { jobId, userId, withdrawnAt: null },
      orderBy: { decidedAt: 'desc' },
    });
  }
}
