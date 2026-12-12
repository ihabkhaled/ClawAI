import { Injectable, Logger } from '@nestjs/common';

import { WorkspaceAdapterFactory } from '../../workspace/adapters/workspace-adapter.factory';
import { OAuthTokenManager } from '../../workspace/managers/oauth-token.manager';
import type { DeletableConnector } from '../types/account-deletion.types';

/**
 * Ends a deleted user's grant at the provider so the stored tokens stop working there too.
 * Best effort and never blocking: a provider that is down, has no revocation endpoint, or a token
 * that no longer decrypts only means the grant is not revoked remotely. The database purge goes on.
 * Tokens and account ids are never logged.
 */
@Injectable()
export class ConnectorGrantRevokerManager {
  private readonly logger = new Logger(ConnectorGrantRevokerManager.name);

  constructor(
    private readonly adapters: WorkspaceAdapterFactory,
    private readonly tokens: OAuthTokenManager,
  ) {}

  /** True only when the provider confirmed the revocation. */
  async revoke(connector: DeletableConnector): Promise<boolean> {
    if (connector.encryptedTokens === null) return false;
    try {
      const adapter = this.adapters.getAdapter(connector.provider);
      if (adapter.revokeToken === undefined) return false;
      const confirmed = await adapter.revokeToken(
        this.tokens.decryptTokenSet(connector.encryptedTokens),
      );
      if (!confirmed) {
        this.logger.warn(`revoke: provider did not confirm provider=${connector.provider}`);
      }
      return confirmed;
    } catch {
      this.logger.warn(`revoke: skipped provider=${connector.provider}`);
      return false;
    }
  }
}
