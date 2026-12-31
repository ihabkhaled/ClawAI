import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type OAuthOwner, type OAuthStateRecord } from '../types/oauth.types';

/** Sign-ins in progress. One per target: starting again forgets the earlier one. */
@Injectable()
export class OAuthStatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async replaceFor(owner: OAuthOwner, record: OAuthStateRecord): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.PluginOAuthState.where({
        userId: owner.userId,
        installId: record.installId,
        serverId: record.serverId,
      }).deleteAndCount();
      await tx.orm.public.PluginOAuthState.create(record);
    });
  }

  async find(stateHash: string): Promise<OAuthStateRecord | null> {
    return this.prisma.orm.public.PluginOAuthState.where({ stateHash })
      .select(
        'stateHash',
        'userId',
        'installId',
        'serverId',
        'verifierCiphertext',
        'browserHash',
        'connectRequestId',
        'issuer',
        'expiresAt',
      )
      .first();
  }

  /** True for exactly one caller: a state is spent once. */
  async consume(stateHash: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PluginOAuthState.where({
      stateHash,
    }).deleteAndCount();
    return result === 1;
  }
}
