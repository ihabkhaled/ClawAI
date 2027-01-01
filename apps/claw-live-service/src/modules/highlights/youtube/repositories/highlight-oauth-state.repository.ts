import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightNewOauthState,
  HighlightStoredOauthState,
} from '../types/highlight-youtube-account.types';

/** Pending sign-ins: one per user, stored by the hash of the state, spent once. */
@Injectable()
export class HighlightOauthStateRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A new sign-in replaces the user's earlier ones. */
  async replaceForUser(state: HighlightNewOauthState): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.HighlightOauthState.where({ userId: state.userId }).deleteAndCount();
      await tx.orm.public.HighlightOauthState.create(state);
    });
  }

  /**
   * Spends the state in one conditional update: only its own user, only once, only before it
   * expires. A refused attempt spends nothing, so another account cannot burn a user's sign-in.
   */
  async consume(
    stateHash: string,
    userId: string,
    now: Date,
  ): Promise<HighlightStoredOauthState | null> {
    const spent = await this.prisma.orm.public.HighlightOauthState.where({
      stateHash,
      userId,
      usedAt: null,
    })
      .where((state) => state.expiresAt.gt(now))
      .updateAndCount({ usedAt: now });
    return spent === 1
      ? this.prisma.orm.public.HighlightOauthState.where({ stateHash }).first()
      : null;
  }
}
