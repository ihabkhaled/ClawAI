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
    await this.prisma.$transaction([
      this.prisma.highlightOauthState.deleteMany({ where: { userId: state.userId } }),
      this.prisma.highlightOauthState.create({ data: state }),
    ]);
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
    const spent = await this.prisma.highlightOauthState.updateMany({
      where: { stateHash, userId, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return spent.count === 1
      ? this.prisma.highlightOauthState.findUnique({ where: { stateHash } })
      : null;
  }
}
