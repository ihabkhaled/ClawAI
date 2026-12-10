import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { OAuthTargetsRepository } from '../repositories/oauth-targets.repository';
import { oauthClientConfigSchema } from '../schemas/oauth-client-config.schema';
import { type OAuthOwner, type OAuthTarget } from '../types/oauth.types';

/**
 * Where a sign-in goes: for an install, the OAuth block of its pinned manifest; for the user's own
 * server, what they typed at registration. Null when the target is not the user's.
 */
@Injectable()
export class OAuthTargetManager {
  constructor(private readonly repository: OAuthTargetsRepository) {}

  load(owner: OAuthOwner): Promise<OAuthTarget | null> {
    return owner.kind === OAuthOwnerKind.INSTALL ? this.fromInstall(owner) : this.fromServer(owner);
  }

  private async fromInstall(owner: OAuthOwner): Promise<OAuthTarget | null> {
    const row = await this.repository.findInstall(owner.userId, owner.id);
    if (row === null) return null;
    const parsed = parsePluginManifest(row.manifest);
    const auth = parsed.ok ? parsed.manifest.auth : null;
    if (auth?.kind !== AuthKind.OAUTH2_PKCE) {
      return { slug: row.slug, usesOAuth: false, config: null };
    }
    const { authorizeUrl, tokenUrl, scopes, clientId } = auth.oauth;
    return {
      slug: row.slug,
      usesOAuth: true,
      config: clientId === undefined ? null : { authorizeUrl, tokenUrl, scopes, clientId },
    };
  }

  private async fromServer(owner: OAuthOwner): Promise<OAuthTarget | null> {
    const row = await this.repository.findServer(owner.userId, owner.id);
    if (row === null) return null;
    if (row.authKind !== AuthKind.OAUTH2_PKCE) {
      return { slug: row.slug, usesOAuth: false, config: null };
    }
    const config = oauthClientConfigSchema.safeParse(row.oauthConfig);
    return { slug: row.slug, usesOAuth: true, config: config.success ? config.data : null };
  }
}
