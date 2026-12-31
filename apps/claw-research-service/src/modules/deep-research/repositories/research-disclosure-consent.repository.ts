import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

import type { ResearchDisclosureConsent } from '../../../generated/prisma';
import type { DeepDisclosureRecordInput } from '../types/deep-disclosure.types';

/** Consent records. They hold no text, and they stay when the job is removed. */
@Injectable()
export class ResearchDisclosureConsentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: DeepDisclosureRecordInput): Promise<void> {
    await this.prisma.orm.public.ResearchDisclosureConsent.create(input);
  }

  /** The newest consent of this owner for this job that was not withdrawn. */
  findActive(jobId: string, userId: string): Promise<ResearchDisclosureConsent | null> {
    return this.prisma.orm.public.ResearchDisclosureConsent.where({
      jobId,
      userId,
      withdrawnAt: null,
    })
      .orderBy((consent) => consent.decidedAt.desc())
      .first();
  }

  /** The newest record of this owner for this job, withdrawn or not. */
  findLatest(jobId: string, userId: string): Promise<ResearchDisclosureConsent | null> {
    return this.prisma.orm.public.ResearchDisclosureConsent.where({ jobId, userId })
      .orderBy((consent) => consent.decidedAt.desc())
      .first();
  }

  /** Marks every live record of this owner for this job; the rows stay as the history of the decision. */
  async withdraw(jobId: string, userId: string, at: Date): Promise<number> {
    const count = await this.prisma.orm.public.ResearchDisclosureConsent.where({
      jobId,
      userId,
      withdrawnAt: null,
    }).updateAndCount({ withdrawnAt: at });
    return count;
  }
}
