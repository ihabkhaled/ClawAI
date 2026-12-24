import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type OAuthOwner, type OAuthStateRecord } from '../types/oauth.types';

/** Sign-ins in progress. One per target: starting again forgets the earlier one. */
@Injectable()
export class OAuthStatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async replaceFor(owner: OAuthOwner, record: OAuthStateRecord): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.pluginOAuthState.deleteMany({
        where: { userId: owner.userId, installId: record.installId, serverId: record.serverId },
      }),
      this.prisma.pluginOAuthState.create({ data: record }),
    ]);
  }

  find(stateHash: string): Promise<OAuthStateRecord | null> {
    return this.prisma.pluginOAuthState.findUnique({
      where: { stateHash },
      select: {
        stateHash: true,
        userId: true,
        installId: true,
        serverId: true,
        verifierCiphertext: true,
        browserHash: true,
        connectRequestId: true,
        issuer: true,
        expiresAt: true,
      },
    });
  }

  /** True for exactly one caller: a state is spent once. */
  async consume(stateHash: string): Promise<boolean> {
    const result = await this.prisma.pluginOAuthState.deleteMany({ where: { stateHash } });
    return result.count === 1;
  }
}
