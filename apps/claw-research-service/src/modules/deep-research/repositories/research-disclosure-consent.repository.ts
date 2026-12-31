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

  /**
   * The newest consent of this owner for this job that was not withdrawn. With a hash, only one for exactly that text:
   * a redirect that lost its race leaves a newer record of a text the job never got.
   */
  findActive(
    jobId: string,
    userId: string,
    inputHash?: string,
  ): Promise<ResearchDisclosureConsent | null> {
    return this.prisma.researchDisclosureConsent.findFirst({
      where: {
        jobId,
        userId,
        withdrawnAt: null,
        ...(inputHash === undefined ? {} : { inputHash }),
      },
      orderBy: { decidedAt: 'desc' },
    });
  }

  /** The newest record of this owner for this job, withdrawn or not. */
  findLatest(jobId: string, userId: string): Promise<ResearchDisclosureConsent | null> {
    return this.prisma.researchDisclosureConsent.findFirst({
      where: { jobId, userId },
      orderBy: { decidedAt: 'desc' },
    });
  }

  /** Marks every live record of this owner for this job; the rows stay as the history of the decision. */
  async withdraw(jobId: string, userId: string, at: Date): Promise<number> {
    const { count } = await this.prisma.researchDisclosureConsent.updateMany({
      where: { jobId, userId, withdrawnAt: null },
      data: { withdrawnAt: at },
    });
    return count;
  }
}
