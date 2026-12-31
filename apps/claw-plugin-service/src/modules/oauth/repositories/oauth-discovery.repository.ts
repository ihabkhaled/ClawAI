import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type DiscoveryWrite, type StoredDiscovery } from '../types/oauth-discovery.types';

/** The sealed discovery blobs, one per server address. Nothing here opens a blob. */
@Injectable()
export class OAuthDiscoveryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(serverKey: string): Promise<StoredDiscovery | null> {
    return this.prisma.orm.public.PluginOAuthDiscovery.where({ serverKey })
      .select('sealed', 'expiresAt')
      .first();
  }

  /**
   * First registration for a server. Two sign-ins that discover at the same moment both register a
   * client; only the first write stands and both then read that one back, so the authorize address and
   * the code exchange always use the same client id.
   */
  async insertIfAbsent(serverKey: string, value: DiscoveryWrite, now: Date): Promise<void> {
    await this.prisma.orm.public.PluginOAuthDiscovery.createAndCount(
      [{ serverKey, ...value, fetchedAt: now }],
      { onConflict: 'skip' },
    );
  }

  /**
   * A refresh of what is stored, only while the stored blob is still the one the caller read. When another
   * process replaced it first (and so may have registered a client), this writes nothing and answers false:
   * the caller reads the winner back instead of overwriting it, so authorize and exchange use the same client.
   */
  async replaceIfUnchanged(
    serverKey: string,
    expectedSealed: string,
    value: DiscoveryWrite,
    now: Date,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.PluginOAuthDiscovery.where({
      serverKey,
      sealed: expectedSealed,
    }).updateAndCount({ ...value, fetchedAt: now });
    return result > 0;
  }

  async delete(serverKey: string): Promise<void> {
    await this.prisma.orm.public.PluginOAuthDiscovery.where({ serverKey }).deleteAndCount();
  }
}
