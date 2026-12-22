import { Injectable } from '@nestjs/common';

import {
  type HighlightTiktokAccount,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightFalseOnDuplicate } from '../../youtube/utilities/highlight-unique-violation.utility';
import type { HighlightTiktokAccountLink } from '../types/highlight-tiktok.types';

/** Connected TikTok accounts. A TikTok account belongs to one ClawAI user. */
@Injectable()
export class HighlightTiktokAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  listForUser(userId: string): Promise<HighlightTiktokAccount[]> {
    return this.prisma.highlightTiktokAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  findOwned(userId: string, accountId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.highlightTiktokAccount.findFirst({ where: { id: accountId, userId } });
  }

  findById(accountId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.highlightTiktokAccount.findUnique({ where: { id: accountId } });
  }

  findByOpenId(openId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.highlightTiktokAccount.findUnique({ where: { openId } });
  }

  /** Connects or reconnects. Null when another user holds this TikTok account. */
  async link(link: HighlightTiktokAccountLink): Promise<HighlightTiktokAccount | null> {
    const { userId, openId, nickname, refreshTokenCipher } = link;
    const current = await this.findByOpenId(openId);
    if (current === null) {
      const created = await this.prisma.highlightTiktokAccount
        .create({ data: { userId, openId, nickname, refreshTokenCipher } })
        .then(() => true)
        .catch(highlightFalseOnDuplicate);
      return created ? this.findByOpenId(openId) : null;
    }
    const written = await this.prisma.highlightTiktokAccount.updateMany({
      where: { id: current.id, userId },
      data: {
        nickname,
        refreshTokenCipher,
        status: HighlightYoutubeAccountStatus.ACTIVE,
        tokenVersion: { increment: 1 },
        refreshLeaseExpiresAt: null,
      },
    });
    return written.count === 1 ? this.findById(current.id) : null;
  }

  /** One refresh at a time across replicas. */
  async claimRefresh(
    accountId: string,
    tokenVersion: number,
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.highlightTiktokAccount.updateMany({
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

  /** Releases the lease and stores the rotated refresh token. False when the row moved on. */
  async finishRefresh(
    accountId: string,
    tokenVersion: number,
    refreshTokenCipher: string | null,
  ): Promise<boolean> {
    const replaced =
      refreshTokenCipher === null ? {} : { refreshTokenCipher, tokenVersion: { increment: 1 } };
    const finished = await this.prisma.highlightTiktokAccount.updateMany({
      where: { id: accountId, tokenVersion },
      data: { refreshLeaseExpiresAt: null, ...replaced },
    });
    return finished.count === 1;
  }

  async requireReauth(accountId: string): Promise<void> {
    await this.prisma.highlightTiktokAccount.updateMany({
      where: { id: accountId },
      data: { status: HighlightYoutubeAccountStatus.REAUTH_REQUIRED, refreshLeaseExpiresAt: null },
    });
  }

  async delete(userId: string, accountId: string): Promise<void> {
    await this.prisma.highlightTiktokAccount.deleteMany({ where: { id: accountId, userId } });
  }
}
