import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  HIGHLIGHT_TIKTOK_CONSENT_VERSION,
  HighlightErrorCode,
  type HighlightTiktokAccountView,
  type HighlightTiktokOauthCompleteRequest,
  type HighlightTiktokOauthStartResponse,
} from '@claw/shared-types';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HIGHLIGHT_OAUTH_STATE_TTL_MS } from '../../youtube/constants/highlight-youtube.constants';
import { HighlightOauthStateRepository } from '../../youtube/repositories/highlight-oauth-state.repository';
import { highlightOauthRandom } from '../../youtube/utilities/highlight-youtube-oauth.utility';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import {
  HIGHLIGHT_TIKTOK_ENDPOINTS,
  HIGHLIGHT_TIKTOK_NICKNAME_MAX_CHARS,
  HIGHLIGHT_TIKTOK_SCOPES,
  HIGHLIGHT_TIKTOK_STATE_HASH_PREFIX,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import type {
  HighlightTiktokCredentials,
  HighlightTiktokEndpoints,
  HighlightTiktokGate,
  HighlightTiktokTokens,
} from '../types/highlight-tiktok.types';
import { highlightTiktokTokenAad } from '../utilities/highlight-tiktok-aad.utility';
import { highlightTiktokLimits } from '../utilities/highlight-tiktok-limits.utility';
import { toHighlightTiktokAccountView } from '../utilities/highlight-tiktok-view.utility';
import { HighlightTiktokGateService } from './highlight-tiktok-gate.service';

/**
 * Connecting a TikTok account: OAuth with a state that is random, stored only as a hash, bound to
 * the signed-in user, spent once and gone after ten minutes. Tokens never reach the browser.
 * TikTok's web sign-in takes no PKCE verifier.
 */
@Injectable()
export class HighlightTiktokConnectService {
  private readonly logger = new Logger(HighlightTiktokConnectService.name);

  constructor(
    private readonly gate: HighlightTiktokGateService,
    private readonly access: HighlightAccessService,
    private readonly states: HighlightOauthStateRepository,
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly sealer: HighlightSecretSealerService,
    private readonly client: HighlightTiktokClient,
    @Inject(HIGHLIGHT_TIKTOK_ENDPOINTS) private readonly endpoints: HighlightTiktokEndpoints,
  ) {}

  async start(userId: string): Promise<HighlightTiktokOauthStartResponse> {
    await this.access.requireNewWork(userId);
    const { credentials } = await this.gate.requirePublishing();
    const state = highlightOauthRandom();
    const expiresAt = new Date(Date.now() + HIGHLIGHT_OAUTH_STATE_TTL_MS);
    await this.states.replaceForUser({
      stateHash: this.stateHash(state),
      userId,
      pkceVerifierCipher: '',
      consentVersion: HIGHLIGHT_TIKTOK_CONSENT_VERSION,
      expiresAt,
    });
    const url = new URL(this.endpoints.authorizeUrl);
    url.search = new URLSearchParams({
      client_key: credentials.clientKey,
      scope: HIGHLIGHT_TIKTOK_SCOPES.join(','),
      redirect_uri: credentials.redirectUri,
      response_type: 'code',
      state,
      disable_auto_auth: '1',
    }).toString();
    return { authorizationUrl: url.toString(), expiresAt: expiresAt.toISOString() };
  }

  async complete(
    userId: string,
    request: HighlightTiktokOauthCompleteRequest,
  ): Promise<HighlightTiktokAccountView> {
    // Checked before the one-time state is spent, so a passing outage does not waste the sign-in.
    await this.access.requireNewWork(userId);
    const state = await this.states.consume(this.stateHash(request.state), userId, new Date());
    if (state === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_OAUTH_STATE_INVALID);
    }
    const gate = await this.gate.requirePublishing();
    const tokens = await this.exchange(gate.credentials, request.code);
    if (!HIGHLIGHT_TIKTOK_SCOPES.every((scope) => tokens.scopes.includes(scope))) {
      await this.revoke(gate.credentials, tokens);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_SCOPE_MISSING);
    }
    return this.store(userId, gate, tokens);
  }

  private async exchange(
    credentials: HighlightTiktokCredentials,
    code: string,
  ): Promise<HighlightTiktokTokens> {
    const answer = await this.client.exchangeCode({ ...credentials, code });
    if (answer.kind === HighlightTiktokResultKind.OK) return answer.value;
    throw new HighlightError(
      answer.kind === HighlightTiktokResultKind.REFUSED
        ? HighlightErrorCode.HIGHLIGHT_TIKTOK_OAUTH_DENIED
        : HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAVAILABLE,
    );
  }

  private async store(
    userId: string,
    { policy, credentials }: HighlightTiktokGate,
    tokens: HighlightTiktokTokens,
  ): Promise<HighlightTiktokAccountView> {
    const { openId } = tokens;
    const current = await this.accounts.findByOpenId(openId);
    // Never revoke a taken account: revoking would end the other user's grant.
    if (current !== null && current.userId !== userId) throw this.taken();
    const mine = await this.accounts.listForUser(userId);
    if (current === null && mine.length >= highlightTiktokLimits(policy).maxAccounts) {
      await this.revoke(credentials, tokens);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_LIMIT);
    }
    const info = await this.client.userInfo(tokens.accessToken);
    if (info.kind !== HighlightTiktokResultKind.OK) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAVAILABLE);
    }
    const account = await this.accounts.link({
      userId,
      openId,
      nickname: info.value.nickname.slice(0, HIGHLIGHT_TIKTOK_NICKNAME_MAX_CHARS),
      refreshTokenCipher: this.sealer.seal(
        tokens.refreshToken,
        highlightTiktokTokenAad(userId, openId),
      ),
    });
    if (account === null) throw this.taken();
    this.logger.log(`tiktok account link ${account.id} connected`);
    return toHighlightTiktokAccountView(account);
  }

  private async revoke(
    credentials: HighlightTiktokCredentials,
    tokens: HighlightTiktokTokens,
  ): Promise<void> {
    await this.client.revoke(credentials.clientKey, credentials.clientSecret, tokens.accessToken);
  }

  private stateHash(state: string): string {
    return sha256Hex(`${HIGHLIGHT_TIKTOK_STATE_HASH_PREFIX}${state}`);
  }

  private taken(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_TAKEN);
  }
}
