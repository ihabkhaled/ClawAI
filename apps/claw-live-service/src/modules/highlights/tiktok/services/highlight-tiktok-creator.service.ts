import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  type HighlightTiktokAccount,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import { HIGHLIGHT_TIKTOK_CANNOT_POST_ERRORS } from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import type { HighlightTiktokCreator } from '../types/highlight-tiktok.types';
import { HighlightTiktokTokenService } from './highlight-tiktok-token.service';

/** The caller's own account and what TikTok says it may post right now (asked every time). */
@Injectable()
export class HighlightTiktokCreatorService {
  constructor(
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly tokens: HighlightTiktokTokenService,
    private readonly client: HighlightTiktokClient,
  ) {}

  async requireAccount(userId: string, accountId: string): Promise<HighlightTiktokAccount> {
    const account = await this.accounts.findOwned(userId, accountId);
    if (account === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_NOT_FOUND);
    }
    if (account.status !== HighlightYoutubeAccountStatus.ACTIVE) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_REAUTH_REQUIRED);
    }
    return account;
  }

  async creator(account: HighlightTiktokAccount): Promise<HighlightTiktokCreator> {
    const token = await this.tokens.accessToken(account.id);
    if (token.kind !== HighlightTiktokResultKind.OK) {
      throw new HighlightError(
        token.kind === HighlightTiktokResultKind.REFUSED
          ? HighlightErrorCode.HIGHLIGHT_TIKTOK_REAUTH_REQUIRED
          : HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAVAILABLE,
      );
    }
    const answer = await this.client.creatorInfo(token.value);
    if (answer.kind === HighlightTiktokResultKind.OK) return answer.value;
    if (answer.kind === HighlightTiktokResultKind.REFUSED) {
      this.tokens.forget(account.id);
      if (HIGHLIGHT_TIKTOK_CANNOT_POST_ERRORS.has(answer.code)) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_CANNOT_POST_NOW);
      }
    }
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAVAILABLE);
  }
}
