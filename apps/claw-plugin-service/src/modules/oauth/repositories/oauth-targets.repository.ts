import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type InstallOAuthRow, type ServerOAuthRow } from '../types/oauth-query.types';

/** What sign-in needs about its target. Always `where { id, owner }`: another user's id finds nothing. */
@Injectable()
export class OAuthTargetsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInstall(userId: string, installId: string): Promise<InstallOAuthRow | null> {
    const row = await this.prisma.pluginInstall.findFirst({
      where: { id: installId, userId },
      select: { plugin: { select: { slug: true } }, version: { select: { manifest: true } } },
    });
    return row === null ? null : { slug: row.plugin.slug, manifest: row.version.manifest };
  }

  findServer(userId: string, serverId: string): Promise<ServerOAuthRow | null> {
    return this.prisma.mcpServer.findFirst({
      where: { id: serverId, ownerUserId: userId },
      select: { slug: true, url: true, authKind: true, oauthConfig: true },
    });
  }
}
