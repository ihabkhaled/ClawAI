import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { OAuthAppResolverManager } from '../../oauth-apps/managers/oauth-app-resolver.manager';
import { type ResolvedOAuthApp } from '../../oauth-apps/types/oauth-app.types';
import { OAuthTargetsRepository } from '../repositories/oauth-targets.repository';
import {
  oauthClientConfigSchema,
  oauthDiscoverSchema,
} from '../schemas/oauth-client-config.schema';
import {
  type ManifestOAuth,
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthTarget,
} from '../types/oauth.types';
import { OAuthDiscoveryManager } from './oauth-discovery.manager';

/**
 * Where a sign-in goes. For an install: the OAuth block of its pinned manifest, with the admin's app
 * for that platform laid over it, or, when there is no app and no public client id, what the MCP server
 * itself publishes. For the user's own server: what they typed at registration, or what the server
 * publishes. Null when the target is not the user's.
 */
@Injectable()
export class OAuthTargetManager {
  constructor(
    private readonly repository: OAuthTargetsRepository,
    private readonly apps: OAuthAppResolverManager,
    private readonly discovery: OAuthDiscoveryManager,
  ) {}

  load(owner: OAuthOwner): Promise<OAuthTarget | null> {
    return owner.kind === OAuthOwnerKind.INSTALL ? this.fromInstall(owner) : this.fromServer(owner);
  }

  private async fromInstall(owner: OAuthOwner): Promise<OAuthTarget | null> {
    const row = await this.repository.findInstall(owner.userId, owner.id);
    if (row === null) return null;
    const parsed = parsePluginManifest(row.manifest);
    const auth = parsed.ok ? parsed.manifest.auth : null;
    if (!parsed.ok || auth?.kind !== AuthKind.OAUTH2_PKCE) {
      return { slug: row.slug, usesOAuth: false, config: null };
    }
    const runtime = parsed.manifest.runtime;
    const serverUrl = runtime.kind === RuntimeKind.MCP_REMOTE ? runtime.server.url : null;
    const app = await this.apps.forSlug(row.slug);
    return {
      slug: row.slug,
      usesOAuth: true,
      config: await this.installConfig(auth.oauth, app, serverUrl),
    };
  }

  private async installConfig(
    base: ManifestOAuth,
    app: ResolvedOAuthApp | null,
    serverUrl: string | null,
  ): Promise<OAuthClientConfig | null> {
    if (app !== null) return this.withApp(base, app, serverUrl);
    if (
      base.clientId !== undefined &&
      base.authorizeUrl !== undefined &&
      base.tokenUrl !== undefined
    ) {
      return {
        authorizeUrl: base.authorizeUrl,
        tokenUrl: base.tokenUrl,
        scopes: base.scopes,
        clientId: base.clientId,
      };
    }
    return serverUrl === null ? null : this.discovery.configFor(serverUrl, base.scopes);
  }

  /**
   * The admin's app brings the client; the addresses are the app's, then the manifest's, then (for an
   * entry that writes none down) what the server publishes.
   */
  private async withApp(
    base: ManifestOAuth,
    app: ResolvedOAuthApp,
    serverUrl: string | null,
  ): Promise<OAuthClientConfig | null> {
    const addresses = await this.addressesFor(base, app, serverUrl);
    if (addresses === null) return null;
    return {
      ...addresses,
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      tokenAuthMethod: app.tokenAuthMethod,
      scopeSeparator: app.scopeSeparator,
      extraAuthorizeParams: app.extraAuthorizeParams,
      usePkce: app.usePkce,
      revocationUrl: app.revocationUrl ?? addresses.revocationUrl ?? null,
    };
  }

  /** The app's addresses, then the manifest's, then what the server publishes when neither names them. */
  private async addressesFor(
    base: ManifestOAuth,
    app: ResolvedOAuthApp,
    serverUrl: string | null,
  ): Promise<Omit<OAuthClientConfig, 'clientId'> | null> {
    const authorizeUrl = app.authorizeUrl ?? base.authorizeUrl;
    const tokenUrl = app.tokenUrl ?? base.tokenUrl;
    if (authorizeUrl !== undefined && tokenUrl !== undefined) {
      return { authorizeUrl, tokenUrl, scopes: base.scopes };
    }
    const published =
      serverUrl === null ? null : await this.discovery.endpointsFor(serverUrl, base.scopes);
    if (published === null) return null;
    return {
      ...published,
      authorizeUrl: authorizeUrl ?? published.authorizeUrl,
      tokenUrl: tokenUrl ?? published.tokenUrl,
    };
  }

  private async fromServer(owner: OAuthOwner): Promise<OAuthTarget | null> {
    const row = await this.repository.findServer(owner.userId, owner.id);
    if (row === null) return null;
    if (row.authKind !== AuthKind.OAUTH2_PKCE) {
      return { slug: row.slug, usesOAuth: false, config: null };
    }
    const config = oauthClientConfigSchema.safeParse(row.oauthConfig);
    if (config.success) return { slug: row.slug, usesOAuth: true, config: config.data };
    const discover = oauthDiscoverSchema.safeParse(row.oauthConfig);
    return {
      slug: row.slug,
      usesOAuth: true,
      config: discover.success
        ? await this.discovery.configFor(row.url, discover.data.scopes)
        : null,
    };
  }
}
