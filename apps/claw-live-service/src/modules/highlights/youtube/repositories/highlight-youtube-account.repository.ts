import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_CHANNEL_LOCK_PREFIX } from '../constants/highlight-youtube.constants';
import { HIGHLIGHT_WAITING_PUBLICATION_STATUSES } from '../constants/highlight-youtube-upload.constants';
import { HighlightAccountLinkKind } from '../enums/highlight-account-link-kind.enum';
import type {
  HighlightAccountLink,
  HighlightAccountLinkResult,
  HighlightRefreshWrite,
  HighlightStoredAccount,
} from '../types/highlight-youtube-account.types';

/**
 * Linked channels. A REVOKED row is a disconnected channel whose grant is still being revoked: the
 * owner never sees it. On such a row `lastVerifiedAt` is when it was disconnected and
 * `refreshLeaseExpiresAt` is when the next revoke is due.
 */
@Injectable()
export class HighlightYoutubeAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listVisible(userId: string): Promise<HighlightStoredAccount[]> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({ userId })
      .where((account) => account.status.neq(HighlightYoutubeAccountStatus.REVOKED))
      .orderBy((account) => account.createdAt.asc())
      .all();
  }

  /** True when the user has at least one working connected channel. */
  async hasActive(userId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightYoutubeAccount.where({
        userId,
        status: HighlightYoutubeAccountStatus.ACTIVE,
      }).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  findOwned(userId: string, accountId: string): Promise<HighlightStoredAccount | null> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({ id: accountId, userId })
      .where((account) => account.status.neq(HighlightYoutubeAccountStatus.REVOKED))
      .first();
  }

  findById(accountId: string): Promise<HighlightStoredAccount | null> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({ id: accountId }).first();
  }

  async listAllForUser(userId: string): Promise<HighlightStoredAccount[]> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({ userId }).all();
  }

  /**
   * Stores a granted channel under a per-channel lock, so two users cannot take it at once. A
   * pending revocation of the same channel is dropped: running it later would also kill this new
   * grant. Uploads that waited for the user to connect again are released.
   */
  link(link: HighlightAccountLink): Promise<HighlightAccountLinkResult> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_CHANNEL_LOCK_PREFIX}${link.channelId}`}, 0))`
          .affectedCount()
          .build(),
      );
      const refusal = await this.refusalFor(tx, link);
      if (refusal !== null) return { kind: refusal };
      await tx.orm.public.HighlightYoutubeAccount.where({
        channelId: link.channelId,
        status: HighlightYoutubeAccountStatus.REVOKED,
      })
        .where((account) => account.userId.neq(link.userId))
        .deleteAndCount();
      const account = await this.upsert(tx, link);
      await tx.orm.public.HighlightPublication.where({
        accountId: account.id,
        errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
      })
        .where((publication) => publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]))
        .updateAndCount({ errorCode: null, nextAttemptAt: null });
      return { kind: HighlightAccountLinkKind.LINKED, account };
    });
  }

  /** Compare-and-set on the token version; true only for the call that changed it. */
  async markReauth(accountId: string, tokenVersion: number): Promise<boolean> {
    const changed = await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      tokenVersion,
      status: HighlightYoutubeAccountStatus.ACTIVE,
    }).updateAndCount({
      status: HighlightYoutubeAccountStatus.REAUTH_REQUIRED,
      refreshLeaseExpiresAt: null,
    });
    if (changed !== 1) return false;
    await this.prisma.orm.public.HighlightPublication.where({ accountId })
      .where((publication) => publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]))
      .updateAndCount({
        errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
        nextAttemptAt: null,
      });
    return true;
  }

  /** The short lease that lets one replica refresh at a time. */
  async claimRefresh(
    accountId: string,
    tokenVersion: number,
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      tokenVersion,
      status: HighlightYoutubeAccountStatus.ACTIVE,
    })
      .where((account) =>
        or(account.refreshLeaseExpiresAt.isNull(), account.refreshLeaseExpiresAt.lt(now)),
      )
      .updateAndCount({ refreshLeaseExpiresAt: until });
    return claimed === 1;
  }

  /** Releases the lease and stores a replacement refresh token. False when the row moved on. */
  async finishRefresh(write: HighlightRefreshWrite): Promise<boolean> {
    const { refreshTokenCipher } = write;
    const held = this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: write.accountId,
      tokenVersion: write.tokenVersion,
    });
    const finished =
      refreshTokenCipher === null
        ? await held.updateAndCount({ refreshLeaseExpiresAt: null })
        : await held.updateAndCount((account, { fns }) => ({
            refreshLeaseExpiresAt: null,
            refreshTokenCipher,
            tokenVersion: fns.add(account.tokenVersion, 1),
          }));
    return finished === 1;
  }

  /**
   * Disconnects: the channel's uploads (with their video ids) and its name are removed now; the
   * sealed token stays only until the grant is revoked.
   */
  async markRevoked(userId: string, accountId: string, now: Date): Promise<boolean> {
    const changed = await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      userId,
    })
      .where((account) => account.status.neq(HighlightYoutubeAccountStatus.REVOKED))
      .updateAndCount((account, { fns }) => ({
        status: HighlightYoutubeAccountStatus.REVOKED,
        channelTitle: '',
        lastVerifiedAt: now,
        refreshLeaseExpiresAt: now,
        tokenVersion: fns.add(account.tokenVersion, 1),
      }));
    if (changed !== 1) return false;
    await this.prisma.orm.public.HighlightPublication.where({ accountId, userId }).deleteAndCount();
    return true;
  }

  async listRevocationsDue(now: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({
      status: HighlightYoutubeAccountStatus.REVOKED,
    })
      .where((account) =>
        or(account.refreshLeaseExpiresAt.isNull(), account.refreshLeaseExpiresAt.lte(now)),
      )
      .limit(take)
      .all();
  }

  async deferRevocation(accountId: string, until: Date): Promise<void> {
    await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      status: HighlightYoutubeAccountStatus.REVOKED,
    }).updateAndCount({ refreshLeaseExpiresAt: until });
  }

  async deleteRevoked(accountId: string): Promise<void> {
    await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      status: HighlightYoutubeAccountStatus.REVOKED,
    }).deleteAndCount();
  }

  /** Removes everything linked to a deleted user. */
  async deleteAllForUser(userId: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.HighlightPublication.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightOauthState.where({ userId }).deleteAndCount();
      await tx.orm.public.HighlightYoutubeAccount.where({ userId }).deleteAndCount();
    });
  }

  /** Oldest check first. */
  async listVerificationDue(verifiedBefore: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where({
      status: HighlightYoutubeAccountStatus.ACTIVE,
    })
      .where((account) => account.lastVerifiedAt.lt(verifiedBefore))
      .orderBy((account) => account.lastVerifiedAt.asc())
      .limit(take)
      .all();
  }

  /** Channels whose stored data could not be checked for too long. */
  async listUnverifiable(verifiedBefore: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.orm.public.HighlightYoutubeAccount.where((account) =>
      and(
        account.status.neq(HighlightYoutubeAccountStatus.REVOKED),
        account.lastVerifiedAt.lt(verifiedBefore),
      ),
    )
      .limit(take)
      .all();
  }

  async recordVerified(accountId: string, channelTitle: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      status: HighlightYoutubeAccountStatus.ACTIVE,
    }).updateAndCount({ channelTitle, lastVerifiedAt: at });
  }

  private async refusalFor(
    tx: PrismaSession,
    link: HighlightAccountLink,
  ): Promise<HighlightAccountLinkKind.CHANNEL_TAKEN | HighlightAccountLinkKind.TOO_MANY | null> {
    const holders = (
      await tx.orm.public.HighlightYoutubeAccount.where({ channelId: link.channelId })
        .where((account) =>
          and(
            account.userId.neq(link.userId),
            account.status.neq(HighlightYoutubeAccountStatus.REVOKED),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    if (holders > 0) return HighlightAccountLinkKind.CHANNEL_TAKEN;
    const others = (
      await tx.orm.public.HighlightYoutubeAccount.where({ userId: link.userId })
        .where((account) =>
          and(
            account.channelId.neq(link.channelId),
            account.status.neq(HighlightYoutubeAccountStatus.REVOKED),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return others >= link.maxAccounts ? HighlightAccountLinkKind.TOO_MANY : null;
  }

  /**
   * A reconnect moves the token version on. The caller holds the channel's lock, so nobody else can
   * insert this pair between the update and the create.
   */
  private async upsert(
    tx: PrismaSession,
    link: HighlightAccountLink,
  ): Promise<HighlightStoredAccount> {
    const { userId, channelId } = link;
    const granted = {
      channelTitle: link.channelTitle,
      refreshTokenCipher: link.refreshTokenCipher,
      scopes: link.scopes,
      status: HighlightYoutubeAccountStatus.ACTIVE,
      consentVersion: link.consentVersion,
      consentedAt: link.consentedAt,
      lastVerifiedAt: link.at,
      refreshLeaseExpiresAt: null,
    };
    const existing = tx.orm.public.HighlightYoutubeAccount.where({ userId, channelId });
    const updated = await existing.updateAndCount((account, { fns }) => ({
      ...granted,
      tokenVersion: fns.add(account.tokenVersion, 1),
    }));
    return updated === 0
      ? tx.orm.public.HighlightYoutubeAccount.create({ userId, channelId, ...granted })
      : requireRow(await existing.first(), 'HighlightYoutubeAccount');
  }
}
