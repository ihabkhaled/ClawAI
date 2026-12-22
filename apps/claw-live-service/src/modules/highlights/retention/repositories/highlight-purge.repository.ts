import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightPurgeAsset,
  HighlightPurgeCandidate,
} from '../types/highlight-retention.types';

@Injectable()
export class HighlightPurgeRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCandidate(jobId: string): Promise<HighlightPurgeCandidate | null> {
    return this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: { id: true, status: true, generation: true },
    });
  }

  listAssets(jobId: string): Promise<HighlightPurgeAsset[]> {
    return this.prisma.highlightAsset.findMany({
      where: { jobId, deletedAt: null },
      select: { kind: true, relativePath: true },
    });
  }

  /**
   * Writes the tombstone and deletes the job with everything that cascades from it, in one
   * transaction. The conditional update locks the row and moves the generation, so a worker still
   * holding the job can commit nothing. False when `fence` no longer matches. The rights, charge
   * and provider-cost rows hold plain ids and stay.
   */
  deleteWithTombstone(jobId: string, fence: Prisma.HighlightJobWhereInput): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.highlightJob.updateMany({
        where: { AND: [{ id: jobId }, fence] },
        data: { generation: { increment: 1 } },
      });
      if (locked.count === 0) return false;
      const job = await tx.highlightJob.findUniqueOrThrow({
        where: { id: jobId },
        select: { userId: true, createdAt: true, failureCode: true },
      });
      await tx.highlightTombstone.upsert({
        where: { jobId },
        create: {
          jobId,
          userId: job.userId,
          jobCreatedAt: job.createdAt,
          failureCode: job.failureCode,
        },
        update: {},
      });
      await tx.highlightJob.delete({ where: { id: jobId } });
      return true;
    });
  }

  async listUserJobIds(userId: string, except: readonly string[], take: number): Promise<string[]> {
    const rows = await this.prisma.highlightJob.findMany({
      where: { userId, id: { notIn: [...except] } },
      select: { id: true },
      take,
    });
    return rows.map((row) => row.id);
  }

  /** The account's Google links, open sign-in states and upload counters. */
  async deleteUserYoutubeData(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.highlightOauthState.deleteMany({ where: { userId } }),
      this.prisma.highlightYoutubeUserQuotaDay.deleteMany({ where: { userId } }),
      this.prisma.highlightYoutubeAccount.deleteMany({ where: { userId } }),
    ]);
  }

  /**
   * What the account's jobs leave behind, in ONE transaction. Refunds and token holds go: both are
   * claims on a wallet and a token window that died with the account, so nothing is left to pay or
   * release. The rights, charge, tombstone and absorbed-cost rows are metering: they keep their
   * amounts and dates and lose the user (`placeholder`, a random id nothing maps back), the address
   * hash and the locale, and the source hash is replaced too. An administrator's name is taken off
   * the policy and app-config rows it signed. A second run matches nothing.
   */
  async anonymiseUserRecords(userId: string, placeholder: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.highlightJobRefund.deleteMany({ where: { userId } }),
      this.prisma.highlightTokenHold.deleteMany({ where: { userId } }),
      // Continue counters only feed the daily limit of an account that no longer exists.
      this.prisma.highlightJobContinue.deleteMany({ where: { userId } }),
      this.prisma.highlightUsageCharge.updateMany({
        where: { userId },
        data: { userId: placeholder },
      }),
      this.prisma.highlightRightsAttestation.updateMany({
        where: { userId },
        data: { userId: placeholder, ipHash: null, locale: null, sourceHash: placeholder },
      }),
      this.prisma.highlightTombstone.updateMany({
        where: { userId },
        data: { userId: placeholder },
      }),
      this.prisma.highlightProviderCost.updateMany({
        where: { absorbedUserId: userId },
        data: { absorbedUserId: placeholder },
      }),
      this.prisma.highlightPolicyVersion.updateMany({
        where: { createdBy: userId },
        data: { createdBy: null },
      }),
      this.prisma.highlightYoutubeAppConfig.updateMany({
        where: { updatedBy: userId },
        data: { updatedBy: null },
      }),
      this.prisma.highlightTiktokAppConfig.updateMany({
        where: { updatedBy: userId },
        data: { updatedBy: null },
      }),
    ]);
  }
}
