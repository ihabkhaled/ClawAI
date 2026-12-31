import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightPurgeAsset,
  HighlightPurgeCandidate,
  HighlightPurgeFence,
} from '../types/highlight-retention.types';

@Injectable()
export class HighlightPurgeRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCandidate(jobId: string): Promise<HighlightPurgeCandidate | null> {
    return this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('id', 'status', 'generation')
      .first();
  }

  async listAssets(jobId: string): Promise<HighlightPurgeAsset[]> {
    return this.prisma.orm.public.HighlightAsset.where({ jobId, deletedAt: null })
      .select('kind', 'relativePath')
      .all();
  }

  /**
   * Writes the tombstone and deletes the job with everything that cascades from it, in one
   * transaction. The conditional update locks the row and moves the generation, so a worker still
   * holding the job can commit nothing. False when `fence` no longer matches. The rights, charge
   * and provider-cost rows hold plain ids and stay.
   */
  deleteWithTombstone(jobId: string, fence: HighlightPurgeFence): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.HighlightJob.where({ id: jobId });
      // `where` takes an equality object or a condition, not their union.
      const fenced = typeof fence === 'function' ? matching.where(fence) : matching.where(fence);
      const locked = await fenced.updateAndCount((job, { fns }) => ({
        generation: fns.add(job.generation, 1),
      }));
      if (locked === 0) return false;
      const job = requireRow(
        await tx.orm.public.HighlightJob.where({ id: jobId })
          .select('userId', 'createdAt', 'failureCode')
          .first(),
        'HighlightJob',
      );
      // An existing tombstone stands.
      await tx.orm.public.HighlightTombstone.createAndCount(
        [{ jobId, userId: job.userId, jobCreatedAt: job.createdAt, failureCode: job.failureCode }],
        { onConflict: 'skip' },
      );
      requireRow(
        await tx.orm.public.HighlightJob.where({ id: jobId }).deleteFirst(),
        'HighlightJob',
      );
      return true;
    });
  }

  async listUserJobIds(userId: string, except: readonly string[], take: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.HighlightJob.where({ userId })
      .where((job) => job.id.notIn([...except]))
      .select('id')
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  /** The account's Google links, open sign-in states and upload counters. */
  async deleteUserYoutubeData(userId: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.HighlightOauthState.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightYoutubeUserQuotaDay.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightYoutubeAccount.where({ userId }).deleteAndCount();
    });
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
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.HighlightJobRefund.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightTokenHold.where({ userId }).deleteAndCount();
      // Continue counters only feed the daily limit of an account that no longer exists.
      await tx.orm.public.HighlightJobContinue.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightUsageCharge.where({ userId }).updateAndCount({
        userId: placeholder,
      });
      await tx.orm.public.HighlightRightsAttestation.where({ userId }).updateAndCount({
        userId: placeholder,
        ipHash: null,
        locale: null,
        sourceHash: placeholder,
      });
      await tx.orm.public.HighlightTombstone.where({ userId }).updateAndCount({
        userId: placeholder,
      });
      await tx.orm.public.HighlightProviderCost.where({ absorbedUserId: userId }).updateAndCount({
        absorbedUserId: placeholder,
      });
      await tx.orm.public.HighlightPolicyVersion.where({ createdBy: userId }).updateAndCount({
        createdBy: null,
      });
      await tx.orm.public.HighlightYoutubeAppConfig.where({ updatedBy: userId }).updateAndCount({
        updatedBy: null,
      });
      await tx.orm.public.HighlightTiktokAppConfig.where({ updatedBy: userId }).updateAndCount({
        updatedBy: null,
      });
    });
  }
}
