import { setTimeout as delay } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';

import { OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import {
  OAUTH_REFRESH_AAD_SUFFIX,
  OAUTH_REFRESH_LOCK_MS,
  OAUTH_REFRESH_SKEW_MS,
  OAUTH_REFRESH_WAIT_ATTEMPTS,
  OAUTH_REFRESH_WAIT_MS,
} from '../constants/oauth.constants';
import { OAuthTokenError } from '../errors/oauth-token.error';
import { OAuthCredentialsRepository } from '../repositories/oauth-credentials.repository';
import {
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthTokenSet,
  type SealedTokenSet,
  type StoredOAuthCredential,
} from '../types/oauth.types';
import { OAuthTargetManager } from './oauth-target.manager';

/**
 * Stores OAuth tokens sealed and hands out a usable access token, refreshing it when it is about to
 * run out. One refresh per credential: calls in this process share one promise, other replicas wait
 * on a database lock (a rotating refresh token used twice would sign the user out).
 */
@Injectable()
export class OAuthTokenManager {
  private readonly logger = new Logger(OAuthTokenManager.name);
  private readonly inFlight = new Map<string, Promise<string | null>>();

  constructor(
    private readonly credentials: OAuthCredentialsRepository,
    private readonly targets: OAuthTargetManager,
    private readonly client: OAuthTokenClient,
    private readonly crypto: CredentialCryptoManager,
  ) {}

  async store(owner: OAuthOwner, tokens: OAuthTokenSet): Promise<void> {
    await this.credentials.save(owner, this.seal(owner, tokens));
  }

  /** The token to send with one request, or null when the user has to sign in (again). */
  async accessToken(owner: OAuthOwner): Promise<string | null> {
    const key = `${owner.kind}:${owner.userId}:${owner.id}`;
    const stored = await this.credentials.find(owner);
    if (stored === null) return null;
    if (!this.expiresWithin(stored, OAUTH_REFRESH_SKEW_MS)) return this.openAccess(owner, stored);
    const running = this.inFlight.get(key);
    if (running !== undefined) return running;
    const work = this.refresh(owner, stored).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, work);
    return work;
  }

  /**
   * Tells the provider to drop the tokens of a connection that is being removed, when it publishes a
   * revocation address. Best effort: any failure answers false and the caller deletes the credential anyway.
   * Call it before the credential is deleted, because it needs the stored tokens.
   */
  async revokeAtProvider(owner: OAuthOwner): Promise<boolean> {
    try {
      const stored = await this.credentials.find(owner);
      if (stored === null) return false;
      const config = (await this.targets.load(owner))?.config ?? null;
      if (config === null || (config.revocationUrl ?? null) === null) return false;
      const refresh = this.openRefresh(owner, stored);
      const access = this.openAccess(owner, stored);
      let accepted = false;
      if (refresh !== null) accepted = await this.client.revoke(config, refresh, 'refresh_token');
      if (access !== null)
        accepted = (await this.client.revoke(config, access, 'access_token')) || accepted;
      return accepted;
    } catch {
      this.logger.warn(`revokeAtProvider: ${owner.kind} ${owner.id} not revoked`);
      return false;
    }
  }

  private async refresh(owner: OAuthOwner, stored: StoredOAuthCredential): Promise<string | null> {
    const refreshToken = this.openRefresh(owner, stored);
    const config = (await this.targets.load(owner))?.config ?? null;
    if (refreshToken === null || config === null) return this.stillValid(owner, stored);
    const now = new Date();
    const lockUntil = new Date(now.getTime() + OAUTH_REFRESH_LOCK_MS);
    const claimed = await this.credentials.claimRefresh(owner, stored.ciphertext, now, lockUntil);
    return claimed
      ? this.refreshLocked(owner, stored, config, refreshToken)
      : this.awaitOther(owner, stored);
  }

  private async refreshLocked(
    owner: OAuthOwner,
    stored: StoredOAuthCredential,
    config: OAuthClientConfig,
    refreshToken: string,
  ): Promise<string | null> {
    try {
      const tokens = await this.client.refresh(config, refreshToken);
      const kept = { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
      await this.credentials.saveRefreshed(owner, stored.ciphertext, this.seal(owner, kept));
      return tokens.accessToken;
    } catch (error) {
      if (!(error instanceof OAuthTokenError)) {
        await this.credentials.releaseRefresh(owner, stored.ciphertext);
        throw error;
      }
      this.logger.warn(`refresh: ${owner.kind} ${owner.id} ${error.kind} ${error.detail}`);
      if (error.kind === OAuthTokenFailureKind.REJECTED) {
        await this.credentials.deleteUnchanged(owner, stored.ciphertext);
        return null;
      }
      await this.credentials.releaseRefresh(owner, stored.ciphertext);
      return this.stillValid(owner, stored);
    }
  }

  /** Another replica holds the lock: wait (bounded) for the token it writes. */
  private async awaitOther(
    owner: OAuthOwner,
    stored: StoredOAuthCredential,
  ): Promise<string | null> {
    for (let attempt = 0; attempt < OAUTH_REFRESH_WAIT_ATTEMPTS; attempt += 1) {
      await delay(OAUTH_REFRESH_WAIT_MS);
      const current = await this.credentials.find(owner);
      if (current === null) return null;
      if (current.ciphertext !== stored.ciphertext) return this.openAccess(owner, current);
    }
    return this.stillValid(owner, stored);
  }

  private stillValid(owner: OAuthOwner, stored: StoredOAuthCredential): string | null {
    return this.expiresWithin(stored, 0) ? null : this.openAccess(owner, stored);
  }

  private expiresWithin(stored: StoredOAuthCredential, milliseconds: number): boolean {
    return stored.expiresAt !== null && stored.expiresAt.getTime() - milliseconds <= Date.now();
  }

  private openAccess(owner: OAuthOwner, stored: StoredOAuthCredential): string | null {
    return this.crypto.open(stored.ciphertext, owner.userId, owner.id);
  }

  private openRefresh(owner: OAuthOwner, stored: StoredOAuthCredential): string | null {
    return stored.refreshCiphertext === null
      ? null
      : this.crypto.open(
          stored.refreshCiphertext,
          owner.userId,
          `${owner.id}${OAUTH_REFRESH_AAD_SUFFIX}`,
        );
  }

  private seal(owner: OAuthOwner, tokens: OAuthTokenSet): SealedTokenSet {
    const access = this.crypto.seal(tokens.accessToken, owner.userId, owner.id);
    const refresh =
      tokens.refreshToken === null
        ? null
        : this.crypto.seal(
            tokens.refreshToken,
            owner.userId,
            `${owner.id}${OAUTH_REFRESH_AAD_SUFFIX}`,
          );
    return {
      ciphertext: access.ciphertext,
      keyVersion: access.keyVersion,
      refreshCiphertext: refresh?.ciphertext ?? null,
      expiresAt:
        tokens.expiresInSeconds === null
          ? null
          : new Date(Date.now() + tokens.expiresInSeconds * 1000),
    };
  }
}
