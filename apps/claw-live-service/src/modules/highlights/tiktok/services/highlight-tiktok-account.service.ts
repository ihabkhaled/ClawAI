import { Injectable, Logger } from '@nestjs/common';
import {
  HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS,
  HighlightErrorCode,
  type HighlightTiktokAccountsResponse,
  type HighlightTiktokCreatorInfoResponse,
  HighlightTiktokPrivacy,
} from '@claw/shared-types';

import {
  type HighlightTiktokAccount,
  HighlightTiktokPostStatus,
} from '../../../../generated/prisma';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HIGHLIGHT_SCHEDULE_MS_PER_DAY } from '../../youtube/constants/highlight-youtube-upload.constants';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import { HIGHLIGHT_TIKTOK_PENDING_STATUSES } from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokPostRow } from '../types/highlight-tiktok.types';
import { highlightTiktokLimits } from '../utilities/highlight-tiktok-limits.utility';
import { toHighlightTiktokAccountView } from '../utilities/highlight-tiktok-view.utility';
import { HighlightTiktokAppService } from './highlight-tiktok-app.service';
import { HighlightTiktokCreatorService } from './highlight-tiktok-creator.service';
import { HighlightTiktokGateService } from './highlight-tiktok-gate.service';
import { HighlightTiktokReleaseService } from './highlight-tiktok-release.service';
import { HighlightTiktokTokenService } from './highlight-tiktok-token.service';

/** The caller's TikTok accounts: list, what each may post, disconnect and account deletion. */
@Injectable()
export class HighlightTiktokAccountService {
  private readonly logger = new Logger(HighlightTiktokAccountService.name);

  constructor(
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly posts: HighlightTiktokPostRepository,
    private readonly gate: HighlightTiktokGateService,
    private readonly access: HighlightAccessService,
    private readonly creators: HighlightTiktokCreatorService,
    private readonly tokens: HighlightTiktokTokenService,
    private readonly app: HighlightTiktokAppService,
    private readonly client: HighlightTiktokClient,
    private readonly release: HighlightTiktokReleaseService,
  ) {}

  async list(userId: string): Promise<HighlightTiktokAccountsResponse> {
    const items = await this.accounts.listForUser(userId);
    return {
      availability: await this.gate.availability(),
      items: items.map(toHighlightTiktokAccountView),
    };
  }

  /** Asked of TikTok every time the post form opens (TikTok's audit rules). */
  async creatorInfo(
    userId: string,
    accountId: string,
  ): Promise<HighlightTiktokCreatorInfoResponse> {
    await this.access.requireNewWork(userId);
    const { policy, credentials } = await this.gate.requirePublishing();
    const account = await this.creators.requireAccount(userId, accountId);
    const creator = await this.creators.creator(account);
    const limits = highlightTiktokLimits(policy);
    const since = new Date(Date.now() - HIGHLIGHT_SCHEDULE_MS_PER_DAY);
    const { sent, latest } = await this.posts.withAccountLock(account.openId, async (db) => ({
      sent: await this.posts.sentSince(db, account.openId, since),
      latest: (await this.posts.queued(db, account.openId)).at(-1)?.publishAt ?? null,
    }));
    return {
      ...creator,
      privacyOptions: creator.privacyOptions.flatMap((option) => {
        const known = toEnumMember(HighlightTiktokPrivacy, option);
        return known === null ? [] : [known];
      }),
      onlyPrivateAllowed: !credentials.audited,
      limits: {
        defaultGapMinutes: limits.defaultGapMinutes,
        maxGapMinutes: limits.maxGapMinutes,
        maxHoldHours: limits.maxHoldHours,
        dailyPostLimit: limits.dailyPosts,
        postsInLast24Hours: sent.length,
        latestPendingAt: latest?.toISOString() ?? null,
        maxTitleChars: HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS,
      },
    };
  }

  /** Stops the account's posts, gives the grant back and deletes the held files. Always open. */
  async disconnect(userId: string, accountId: string, now: Date = new Date()): Promise<void> {
    const account = await this.accounts.findOwned(userId, accountId);
    if (account === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_NOT_FOUND);
    }
    await this.remove(account, now);
    await this.release.releaseDue(now);
  }

  /** A deleted user: every grant is revoked (best effort) and every account row removed. */
  async purgeUser(userId: string, now: Date = new Date()): Promise<void> {
    for (const account of await this.accounts.listForUser(userId)) await this.remove(account, now);
    await this.release.releaseDue(now);
  }

  private async remove(account: HighlightTiktokAccount, now: Date): Promise<void> {
    for (const post of await this.posts.listForAccount(account.id)) await this.stop(post, now);
    await this.revoke(account);
    this.tokens.forget(account.id);
    await this.accounts.delete(account.userId, account.id);
  }

  /** Not yet sent: cancelled. Already sent: nobody can know any more how it ends. */
  private async stop(post: HighlightTiktokPostRow, now: Date): Promise<void> {
    const sent = post.initStartedAt !== null;
    const stopped = await this.posts.patchUnchanged(
      post,
      sent
        ? {
            status: HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
            errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN,
            pullExpiresAt: now,
          }
        : { status: HighlightTiktokPostStatus.CANCELLED, activeKey: null },
    );
    if (stopped) return;
    // The sender changed it meanwhile: read it again.
    const current = await this.posts.findById(post.id);
    if (current !== null && HIGHLIGHT_TIKTOK_PENDING_STATUSES.includes(current.status)) {
      await this.stop(current, now);
    }
  }

  private async revoke(account: HighlightTiktokAccount): Promise<void> {
    const credentials = await this.app.credentials();
    const token = await this.tokens.accessToken(account.id);
    const revoked =
      credentials !== null &&
      token.kind === HighlightTiktokResultKind.OK &&
      (await this.client.revoke(credentials.clientKey, credentials.clientSecret, token.value));
    if (!revoked) this.logger.warn('a tiktok grant could not be revoked');
  }
}
