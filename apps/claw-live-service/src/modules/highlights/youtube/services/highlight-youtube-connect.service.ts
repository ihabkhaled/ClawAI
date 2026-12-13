import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  HIGHLIGHT_YOUTUBE_CONSENT_VERSION,
  HighlightErrorCode,
  type HighlightPolicySettings,
  type HighlightYoutubeAccountView,
  type HighlightYoutubeOauthCompleteRequest,
  type HighlightYoutubeOauthStartRequest,
  type HighlightYoutubeOauthStartResponse,
} from '@claw/shared-types';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { HIGHLIGHT_DEFAULT_YOUTUBE_MAX_ACCOUNTS } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightGoogleOauthClient } from '../clients/highlight-google-oauth.client';
import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import {
  HIGHLIGHT_OAUTH_STATE_TTL_MS,
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
} from '../constants/highlight-youtube.constants';
import { HighlightAccountLinkKind } from '../enums/highlight-account-link-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightOauthStateRepository } from '../repositories/highlight-oauth-state.repository';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type {
  HighlightChannel,
  HighlightGoogleEndpoints,
  HighlightGoogleTokens,
} from '../types/highlight-google.types';
import type {
  HighlightStoredAccount,
  HighlightStoredOauthState,
  HighlightYoutubeCredentials,
} from '../types/highlight-youtube-account.types';
import {
  highlightRefreshTokenAad,
  highlightVerifierAad,
} from '../utilities/highlight-youtube-aad.utility';
import {
  highlightAuthorizationUrl,
  highlightCodeChallenge,
  highlightDownloadScopeGranted,
  highlightOauthRandom,
  highlightScopesGranted,
} from '../utilities/highlight-youtube-oauth.utility';
import { toHighlightAccountView } from '../utilities/highlight-youtube-view.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';

/**
 * Connecting a channel: OAuth with PKCE and a state that is random, stored only as a hash, bound
 * to the signed-in user, spent once and gone after ten minutes. Tokens never reach the browser.
 */
@Injectable()
export class HighlightYoutubeConnectService {
  private readonly logger = new Logger(HighlightYoutubeConnectService.name);

  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly access: HighlightAccessService,
    private readonly states: HighlightOauthStateRepository,
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly sealer: HighlightSecretSealerService,
    private readonly oauth: HighlightGoogleOauthClient,
    private readonly api: HighlightYoutubeApiClient,
    @Inject(HIGHLIGHT_YOUTUBE_ENDPOINTS) private readonly endpoints: HighlightGoogleEndpoints,
  ) {}

  async start(
    userId: string,
    request: HighlightYoutubeOauthStartRequest,
  ): Promise<HighlightYoutubeOauthStartResponse> {
    if (request.consentVersion !== HIGHLIGHT_YOUTUBE_CONSENT_VERSION) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    await this.access.requireNewWork(userId);
    const { credentials, policy } = await this.gate.requirePublishing();
    const state = highlightOauthRandom();
    const verifier = highlightOauthRandom();
    const stateHash = sha256Hex(state);
    const expiresAt = new Date(Date.now() + HIGHLIGHT_OAUTH_STATE_TTL_MS);
    await this.states.replaceForUser({
      stateHash,
      userId,
      pkceVerifierCipher: this.sealer.seal(verifier, highlightVerifierAad(userId, stateHash)),
      consentVersion: request.consentVersion,
      expiresAt,
    });
    return {
      authorizationUrl: highlightAuthorizationUrl({
        authorizeUrl: this.endpoints.authorizeUrl,
        clientId: credentials.clientId,
        redirectUri: credentials.redirectUri,
        state,
        codeChallenge: highlightCodeChallenge(verifier),
        // Off unless an administrator switched it on: then the request is what it always was.
        includeDownloadScope: policy.youtubeDownloadScopeEnabled === true,
      }),
      expiresAt: expiresAt.toISOString(),
    };
  }

  async complete(
    userId: string,
    request: HighlightYoutubeOauthCompleteRequest,
  ): Promise<HighlightYoutubeAccountView> {
    // Checked before the one-time state is spent, so a passing outage does not waste the sign-in.
    await this.access.requireNewWork(userId);
    const state = await this.states.consume(sha256Hex(request.state), userId, new Date());
    if (state === null) throw this.invalidState();
    const { credentials, policy } = await this.gate.requirePublishing();
    const tokens = await this.exchange(credentials, state, request.code);
    if (tokens.refreshToken === null || !highlightScopesGranted(tokens.scopes)) {
      await this.oauth.revoke(tokens.refreshToken ?? tokens.accessToken);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_SCOPE_MISSING);
    }
    const channel = await this.channelOf(tokens.accessToken, tokens.refreshToken);
    const maxAccounts = policy.youtubeMaxAccountsPerUser ?? HIGHLIGHT_DEFAULT_YOUTUBE_MAX_ACCOUNTS;
    const account = await this.store(userId, state, channel, tokens, maxAccounts);
    this.logger.log(`channel link ${account.id} connected`);
    await this.checkDownloadScope(policy, tokens);
    return toHighlightAccountView(account);
  }

  /**
   * With the experimental download permission switched on and granted, asks Google once whether
   * the token really carries it. Only the yes or no is logged; the answer changes nothing and a
   * failed check never fails the connection.
   */
  private async checkDownloadScope(
    policy: HighlightPolicySettings,
    tokens: HighlightGoogleTokens,
  ): Promise<void> {
    if (
      policy.youtubeDownloadScopeEnabled !== true ||
      !highlightDownloadScopeGranted(tokens.scopes)
    ) {
      return;
    }
    const carried = await this.oauth.tokenScopes(tokens.accessToken);
    this.logger.log(
      `download permission check verified=${String(carried !== null && highlightDownloadScopeGranted(carried))}`,
    );
  }

  private async exchange(
    credentials: HighlightYoutubeCredentials,
    state: HighlightStoredOauthState,
    code: string,
  ): Promise<HighlightGoogleTokens> {
    const codeVerifier = this.sealer.open(
      state.pkceVerifierCipher,
      highlightVerifierAad(state.userId, state.stateHash),
    );
    if (codeVerifier === null) throw this.invalidState();
    const answer = await this.oauth.exchangeCode({ ...credentials, code, codeVerifier });
    if (answer.kind === HighlightYoutubeResultKind.OK) return answer.value;
    if (answer.failure === HighlightYoutubeFailure.APP) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED);
    }
    throw new HighlightError(
      answer.failure === HighlightYoutubeFailure.TRANSIENT
        ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED
        : HighlightErrorCode.HIGHLIGHT_YOUTUBE_OAUTH_DENIED,
    );
  }

  /** A grant with no channel is given back at once. A passing failure just drops the tokens. */
  private async channelOf(accessToken: string, refreshToken: string): Promise<HighlightChannel> {
    const answer = await this.api.ownChannel(accessToken);
    if (answer.kind === HighlightYoutubeResultKind.OK && answer.value !== null) {
      return answer.value;
    }
    if (
      answer.kind === HighlightYoutubeResultKind.FAILED &&
      answer.failure !== HighlightYoutubeFailure.CHANNEL_UNUSABLE
    ) {
      throw new HighlightError(
        // The YouTube Data API is not enabled in the Google project: only the admin can fix it.
        answer.failure === HighlightYoutubeFailure.APP
          ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED
          : HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED,
      );
    }
    await this.oauth.revoke(refreshToken);
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_NO_CHANNEL);
  }

  private async store(
    userId: string,
    state: HighlightStoredOauthState,
    channel: HighlightChannel,
    tokens: HighlightGoogleTokens,
    maxAccounts: number,
  ): Promise<HighlightStoredAccount> {
    const refreshToken = tokens.refreshToken ?? '';
    const linked = await this.accounts.link({
      userId,
      channelId: channel.id,
      channelTitle: channel.title,
      refreshTokenCipher: this.sealer.seal(
        refreshToken,
        highlightRefreshTokenAad(userId, channel.id),
      ),
      scopes: tokens.scopes,
      consentVersion: state.consentVersion,
      // Accepted when the sign-in was started with that version, not when Google came back.
      consentedAt: state.createdAt,
      at: new Date(),
      maxAccounts,
    });
    if (linked.kind === HighlightAccountLinkKind.LINKED) return linked.account;
    // Never revoke a taken channel: revoking ends the whole grant, the other user's included.
    if (linked.kind === HighlightAccountLinkKind.CHANNEL_TAKEN) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_CHANNEL_TAKEN);
    }
    await this.oauth.revoke(refreshToken);
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
  }

  private invalidState(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID);
  }
}
