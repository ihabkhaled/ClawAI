import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightYoutubeAccountStatus, type Prisma } from '../../../../generated/prisma';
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

  listVisible(userId: string): Promise<HighlightStoredAccount[]> {
    return this.prisma.highlightYoutubeAccount.findMany({
      where: { userId, status: { not: HighlightYoutubeAccountStatus.REVOKED } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** True when the user has at least one working connected channel. */
  async hasActive(userId: string): Promise<boolean> {
    const count = await this.prisma.highlightYoutubeAccount.count({
      where: { userId, status: HighlightYoutubeAccountStatus.ACTIVE },
    });
    return count > 0;
  }

  findOwned(userId: string, accountId: string): Promise<HighlightStoredAccount | null> {
    return this.prisma.highlightYoutubeAccount.findFirst({
      where: { id: accountId, userId, status: { not: HighlightYoutubeAccountStatus.REVOKED } },
    });
  }

  findById(accountId: string): Promise<HighlightStoredAccount | null> {
    return this.prisma.highlightYoutubeAccount.findUnique({ where: { id: accountId } });
  }

  listAllForUser(userId: string): Promise<HighlightStoredAccount[]> {
    return this.prisma.highlightYoutubeAccount.findMany({ where: { userId } });
  }

  /**
   * Stores a granted channel under a per-channel lock, so two users cannot take it at once. A
   * pending revocation of the same channel is dropped: running it later would also kill this new
   * grant. Uploads that waited for the user to connect again are released.
   */
  link(link: HighlightAccountLink): Promise<HighlightAccountLinkResult> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_CHANNEL_LOCK_PREFIX}${link.channelId}`}, 0))`;
      const refusal = await this.refusalFor(tx, link);
      if (refusal !== null) return { kind: refusal };
      await tx.highlightYoutubeAccount.deleteMany({
        where: {
          channelId: link.channelId,
          userId: { not: link.userId },
          status: HighlightYoutubeAccountStatus.REVOKED,
        },
      });
      const account = await this.upsert(tx, link);
      await tx.highlightPublication.updateMany({
        where: {
          accountId: account.id,
          status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] },
          errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
        },
        data: { errorCode: null, nextAttemptAt: null },
      });
      return { kind: HighlightAccountLinkKind.LINKED, account };
    });
  }

  /** Compare-and-set on the token version; true only for the call that changed it. */
  async markReauth(accountId: string, tokenVersion: number): Promise<boolean> {
    const changed = await this.prisma.highlightYoutubeAccount.updateMany({
      where: { id: accountId, tokenVersion, status: HighlightYoutubeAccountStatus.ACTIVE },
      data: { status: HighlightYoutubeAccountStatus.REAUTH_REQUIRED, refreshLeaseExpiresAt: null },
    });
    if (changed.count !== 1) return false;
    await this.prisma.highlightPublication.updateMany({
      where: { accountId, status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] } },
      data: {
        errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
        nextAttemptAt: null,
      },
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
    const claimed = await this.prisma.highlightYoutubeAccount.updateMany({
      where: {
        id: accountId,
        tokenVersion,
        status: HighlightYoutubeAccountStatus.ACTIVE,
        OR: [{ refreshLeaseExpiresAt: null }, { refreshLeaseExpiresAt: { lt: now } }],
      },
      data: { refreshLeaseExpiresAt: until },
    });
    return claimed.count === 1;
  }

  /** Releases the lease and stores a replacement refresh token. False when the row moved on. */
  async finishRefresh(write: HighlightRefreshWrite): Promise<boolean> {
    const replaced =
      write.refreshTokenCipher === null
        ? {}
        : { refreshTokenCipher: write.refreshTokenCipher, tokenVersion: { increment: 1 } };
    const finished = await this.prisma.highlightYoutubeAccount.updateMany({
      where: { id: write.accountId, tokenVersion: write.tokenVersion },
      data: { refreshLeaseExpiresAt: null, ...replaced },
    });
    return finished.count === 1;
  }

  /**
   * Disconnects: the channel's uploads (with their video ids) and its name are removed now; the
   * sealed token stays only until the grant is revoked.
   */
  async markRevoked(userId: string, accountId: string, now: Date): Promise<boolean> {
    const changed = await this.prisma.highlightYoutubeAccount.updateMany({
      where: { id: accountId, userId, status: { not: HighlightYoutubeAccountStatus.REVOKED } },
      data: {
        status: HighlightYoutubeAccountStatus.REVOKED,
        channelTitle: '',
        lastVerifiedAt: now,
        refreshLeaseExpiresAt: now,
        tokenVersion: { increment: 1 },
      },
    });
    if (changed.count !== 1) return false;
    await this.prisma.highlightPublication.deleteMany({ where: { accountId, userId } });
    return true;
  }

  listRevocationsDue(now: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.highlightYoutubeAccount.findMany({
      where: {
        status: HighlightYoutubeAccountStatus.REVOKED,
        OR: [{ refreshLeaseExpiresAt: null }, { refreshLeaseExpiresAt: { lte: now } }],
      },
      take,
    });
  }

  async deferRevocation(accountId: string, until: Date): Promise<void> {
    await this.prisma.highlightYoutubeAccount.updateMany({
      where: { id: accountId, status: HighlightYoutubeAccountStatus.REVOKED },
      data: { refreshLeaseExpiresAt: until },
    });
  }

  async deleteRevoked(accountId: string): Promise<void> {
    await this.prisma.highlightYoutubeAccount.deleteMany({
      where: { id: accountId, status: HighlightYoutubeAccountStatus.REVOKED },
    });
  }

  /** Removes everything linked to a deleted user. */
  async deleteAllForUser(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.highlightPublication.deleteMany({ where: { userId } }),
      this.prisma.highlightOauthState.deleteMany({ where: { userId } }),
      this.prisma.highlightYoutubeAccount.deleteMany({ where: { userId } }),
    ]);
  }

  /** Oldest check first. */
  listVerificationDue(verifiedBefore: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.highlightYoutubeAccount.findMany({
      where: {
        status: HighlightYoutubeAccountStatus.ACTIVE,
        lastVerifiedAt: { lt: verifiedBefore },
      },
      orderBy: { lastVerifiedAt: 'asc' },
      take,
    });
  }

  /** Channels whose stored data could not be checked for too long. */
  listUnverifiable(verifiedBefore: Date, take: number): Promise<HighlightStoredAccount[]> {
    return this.prisma.highlightYoutubeAccount.findMany({
      where: {
        status: { not: HighlightYoutubeAccountStatus.REVOKED },
        lastVerifiedAt: { lt: verifiedBefore },
      },
      take,
    });
  }

  async recordVerified(accountId: string, channelTitle: string, at: Date): Promise<void> {
    await this.prisma.highlightYoutubeAccount.updateMany({
      where: { id: accountId, status: HighlightYoutubeAccountStatus.ACTIVE },
      data: { channelTitle, lastVerifiedAt: at },
    });
  }

  private async refusalFor(
    tx: Prisma.TransactionClient,
    link: HighlightAccountLink,
  ): Promise<HighlightAccountLinkKind.CHANNEL_TAKEN | HighlightAccountLinkKind.TOO_MANY | null> {
    const holders = await tx.highlightYoutubeAccount.count({
      where: {
        channelId: link.channelId,
        userId: { not: link.userId },
        status: { not: HighlightYoutubeAccountStatus.REVOKED },
      },
    });
    if (holders > 0) return HighlightAccountLinkKind.CHANNEL_TAKEN;
    const others = await tx.highlightYoutubeAccount.count({
      where: {
        userId: link.userId,
        channelId: { not: link.channelId },
        status: { not: HighlightYoutubeAccountStatus.REVOKED },
      },
    });
    return others >= link.maxAccounts ? HighlightAccountLinkKind.TOO_MANY : null;
  }

  private upsert(
    tx: Prisma.TransactionClient,
    link: HighlightAccountLink,
  ): Promise<HighlightStoredAccount> {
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
    return tx.highlightYoutubeAccount.upsert({
      where: { userId_channelId: { userId: link.userId, channelId: link.channelId } },
      create: { userId: link.userId, channelId: link.channelId, ...granted },
      update: { ...granted, tokenVersion: { increment: 1 } },
    });
  }
}
