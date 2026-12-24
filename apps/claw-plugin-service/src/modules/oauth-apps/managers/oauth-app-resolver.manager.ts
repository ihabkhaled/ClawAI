import { Injectable, Logger } from '@nestjs/common';

import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAUTH_APP_SEAL_PREFIX, OAUTH_APP_SEAL_USER } from '../constants/oauth-apps.constants';
import { OAuthAppsRepository } from '../repositories/oauth-apps.repository';
import { type ResolvedOAuthApp } from '../types/oauth-app.types';
import { toStringParams } from '../utilities/string-params.utility';

/**
 * The app a catalogue slug signs in with, with its secret opened for the one request that needs it. A
 * secret that no longer opens (key changed, row moved) reads as "no app": the sign-in then says it is
 * not set up, and nothing about the secret is logged.
 */
@Injectable()
export class OAuthAppResolverManager {
  private readonly logger = new Logger(OAuthAppResolverManager.name);

  constructor(
    private readonly repository: OAuthAppsRepository,
    private readonly crypto: CredentialCryptoManager,
  ) {}

  async forSlug(slug: string): Promise<ResolvedOAuthApp | null> {
    const record = await this.repository.findBySlug(slug);
    if (record === null) return null;
    let clientSecret: string | null = null;
    if (record.secretCiphertext !== null) {
      clientSecret = this.crypto.open(
        record.secretCiphertext,
        OAUTH_APP_SEAL_USER,
        `${OAUTH_APP_SEAL_PREFIX}${record.name}`,
      );
      if (clientSecret === null) {
        this.logger.warn(`forSlug: the stored secret of app ${record.name} does not open`);
        return null;
      }
    }
    return {
      name: record.name,
      clientId: record.clientId,
      clientSecret,
      tokenAuthMethod: record.tokenAuthMethod,
      scopeSeparator: record.scopeSeparator,
      extraAuthorizeParams: toStringParams(record.extraAuthorizeParams),
      usePkce: record.usePkce,
      authorizeUrl: record.authorizeUrl,
      tokenUrl: record.tokenUrl,
      revocationUrl: record.revocationUrl,
    };
  }

  /** Slugs whose sign-in has an app, so the catalogue can tell "ready" from "needs admin setup". */
  boundSlugs(): Promise<string[]> {
    return this.repository.boundSlugs();
  }
}
