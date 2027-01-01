import { or } from '@prisma/orm-postgres/orm-client';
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

  async listForUser(userId: string): Promise<HighlightTiktokAccount[]> {
    return this.prisma.orm.public.HighlightTiktokAccount.where({ userId })
      .orderBy((account) => account.createdAt.asc())
      .all();
  }

  findOwned(userId: string, accountId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.orm.public.HighlightTiktokAccount.where({ id: accountId, userId }).first();
  }

  findById(accountId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.orm.public.HighlightTiktokAccount.where({ id: accountId }).first();
  }

  findByOpenId(openId: string): Promise<HighlightTiktokAccount | null> {
    return this.prisma.orm.public.HighlightTiktokAccount.where({ openId }).first();
  }

  /** Connects or reconnects. Null when another user holds this TikTok account. */
  async link(link: HighlightTiktokAccountLink): Promise<HighlightTiktokAccount | null> {
    const { userId, openId, nickname, refreshTokenCipher } = link;
    const current = await this.findByOpenId(openId);
    if (current === null) {
      const created = await this.prisma.orm.public.HighlightTiktokAccount.create({
        userId,
        openId,
        nickname,
        refreshTokenCipher,
      })
        .then(() => true)
        .catch(highlightFalseOnDuplicate);
      return created ? this.findByOpenId(openId) : null;
    }
    const written = await this.prisma.orm.public.HighlightTiktokAccount.where({
      id: current.id,
      userId,
    }).updateAndCount((account, { fns }) => ({
      nickname,
      refreshTokenCipher,
      status: HighlightYoutubeAccountStatus.ACTIVE,
      tokenVersion: fns.add(account.tokenVersion, 1),
      refreshLeaseExpiresAt: null,
    }));
    return written === 1 ? this.findById(current.id) : null;
  }

  /** One refresh at a time across replicas. */
  async claimRefresh(
    accountId: string,
    tokenVersion: number,
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.orm.public.HighlightTiktokAccount.where({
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

  /** Releases the lease and stores the rotated refresh token. False when the row moved on. */
  async finishRefresh(
    accountId: string,
    tokenVersion: number,
    refreshTokenCipher: string | null,
  ): Promise<boolean> {
    const held = this.prisma.orm.public.HighlightTiktokAccount.where({
      id: accountId,
      tokenVersion,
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

  async requireReauth(accountId: string): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokAccount.where({ id: accountId }).updateAndCount({
      status: HighlightYoutubeAccountStatus.REAUTH_REQUIRED,
      refreshLeaseExpiresAt: null,
    });
  }

  async delete(userId: string, accountId: string): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokAccount.where({
      id: accountId,
      userId,
    }).deleteAndCount();
  }
}
