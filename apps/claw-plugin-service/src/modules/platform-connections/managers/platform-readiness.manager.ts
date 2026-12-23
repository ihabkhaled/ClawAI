import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { PlatformAppMode } from '../../admin-curation/types/platform-seed.types';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { platformAppModeOf } from '../utilities/platform-app-mode.utility';
import { PlatformConnectionsRepository } from '../repositories/platform-connections.repository';

/**
 * Can a user connect this platform right now? It needs no app, or its OAuth app exists (an admin typed
 * the client once), or the server accepts dynamic client registration. The mode comes from the seed when
 * there is one, else from the manifest: an OAuth entry that says `discovery` registers itself, any other OAuth
 * entry needs an app (its own client id, or one an admin registered), anything else needs no app.
 */
@Injectable()
export class PlatformReadinessManager {
  constructor(private readonly repository: PlatformConnectionsRepository) {}

  appSlugs(): Promise<Set<string>> {
    return this.repository.slugsWithApp();
  }

  modeOf(slug: string, manifest: PluginManifest): PlatformAppMode {
    return platformAppModeOf(slug, manifest);
  }

  /** True when nothing is missing on the admin's side. */
  isReady(
    mode: PlatformAppMode,
    slug: string,
    manifest: PluginManifest,
    appSlugs: ReadonlySet<string>,
  ): boolean {
    if (mode !== PlatformAppMode.ADMIN_APP) return true;
    const hasClient =
      manifest.auth.kind === AuthKind.OAUTH2_PKCE && manifest.auth.oauth.clientId !== undefined;
    return hasClient || appSlugs.has(slug);
  }
}
