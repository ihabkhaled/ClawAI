import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenManager } from '../../oauth/managers/oauth-token.manager';
import { McpServerSecretsRepository } from '../repositories/mcp-server-secrets.repository';
import { type McpEndpoint } from '../types/mcp-client.types';
import { buildCredentialHeaders } from '../utilities/credential-header.utility';

/**
 * Builds the endpoint (URL plus credential headers) for a call to one user server. The
 * credential is opened here, for this one request, and attached only to that server's own URL.
 */
@Injectable()
export class McpEndpointManager {
  constructor(
    private readonly secrets: McpServerSecretsRepository,
    private readonly crypto: CredentialCryptoManager,
    private readonly oauth: OAuthTokenManager,
  ) {}

  /** Null when the server needs a credential that is missing or no longer opens. */
  async forServer(server: {
    id: string;
    ownerUserId: string;
    url: string;
    authKind: AuthKind;
  }): Promise<McpEndpoint | null> {
    if (server.authKind === AuthKind.NONE) return { url: server.url, headers: {} };
    if (server.authKind === AuthKind.OAUTH2_PKCE) return this.signedIn(server);
    const sealed = await this.secrets.findSealed(server.ownerUserId, server.id);
    if (sealed === null) return null;
    const value = this.crypto.open(sealed.ciphertext, server.ownerUserId, server.id);
    if (value === null) return null;
    return {
      url: server.url,
      headers: buildCredentialHeaders(sealed.kind, sealed.headerName, value),
    };
  }

  private async signedIn(server: {
    id: string;
    ownerUserId: string;
    url: string;
  }): Promise<McpEndpoint | null> {
    const bearer = await this.oauth.accessToken({
      kind: OAuthOwnerKind.SERVER,
      userId: server.ownerUserId,
      id: server.id,
    });
    if (bearer === null) return null;
    return {
      url: server.url,
      headers: buildCredentialHeaders(AuthKind.OAUTH2_PKCE, '', bearer),
    };
  }
}
