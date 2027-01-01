import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type InstallOAuthRow, type ServerOAuthRow } from '../types/oauth-query.types';

/** What sign-in needs about its target. Always `where { id, owner }`: another user's id finds nothing. */
@Injectable()
export class OAuthTargetsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInstall(userId: string, installId: string): Promise<InstallOAuthRow | null> {
    const row = await this.prisma.orm.public.PluginInstall.where({ id: installId, userId })
      .include('plugin', (plugin) => plugin.select('slug'))
      .include('version', (version) => version.select('manifest'))
      .first();
    if (row === null) return null;
    const { plugin, version } = withRelation(withRelation(row, 'plugin'), 'version');
    return { slug: plugin.slug, manifest: version.manifest };
  }

  async findServer(userId: string, serverId: string): Promise<ServerOAuthRow | null> {
    return this.prisma.orm.public.McpServer.where({ id: serverId, ownerUserId: userId })
      .select('slug', 'url', 'authKind', 'oauthConfig')
      .first();
  }
}
