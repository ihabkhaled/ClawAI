import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { McpErrorCode } from '../../../common/enums/mcp-error-code.enum';
import { OAuthCallbackReason } from '../../../common/enums/oauth-callback-reason.enum';
import { OAuthErrorCode } from '../../../common/enums/oauth-error-code.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { constantTimeEqual } from '../../../common/utilities/constant-time-equal.utility';
import { EGRESS_ALLOWED_PORTS } from '../../egress/constants/egress.constants';
import { assertPublicUrl } from '../../egress/utilities/assert-public-url.utility';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { installNotFound } from '../../installs/utilities/install-not-found.utility';
import { McpServerReviewService } from '../../mcp-servers/services/mcp-server-review.service';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import {
  OAUTH_CATALOG_PAGE,
  OAUTH_CONNECTED_PAGE,
  OAUTH_COOKIE_NAME_HASH_LENGTH,
  OAUTH_COOKIE_PREFIX,
  OAUTH_INVALID_CLIENT,
  OAUTH_SERVERS_PAGE,
  OAUTH_SIGN_IN_LISTENER,
  OAUTH_STATE_TTL_MS,
  OAUTH_VERIFIER_AAD_PREFIX,
  PROVIDER_ACCESS_DENIED,
} from '../constants/oauth.constants';
import { OAuthTokenError } from '../errors/oauth-token.error';
import { OAuthDiscoveryManager } from '../managers/oauth-discovery.manager';
import { OAuthTargetManager } from '../managers/oauth-target.manager';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import { OAuthStatesRepository } from '../repositories/oauth-states.repository';
import { oauthCallbackQuerySchema } from '../schemas/oauth-callback.schema';
import {
  type OAuthCallbackOutcome,
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthSignInFinished,
  type OAuthSignInListener,
  type OAuthStartOptions,
  type OAuthStartResult,
  type OAuthStateRecord,
} from '../types/oauth.types';
import { canonicalAddress } from '../utilities/oauth-discovery-urls.utility';
import { buildAuthorizeUrl } from '../utilities/build-authorize-url.utility';
import { oauthRedirectUri } from '../utilities/oauth-redirect-uri.utility';
import { pkceChallenge, randomOAuthValue, sha256Hex } from '../utilities/pkce.utility';
import { readCookie } from '../utilities/read-cookie.utility';

/**
 * OAuth 2 authorization code with PKCE (S256). The state is single use, lives ten minutes, belongs to
 * one user and one target, and only works in the browser that started it (an HttpOnly cookie), so a
 * link sent to somebody else cannot connect their provider account to the sender.
 */
@Injectable()
export class OAuthSignInService {
  private readonly logger = new Logger(OAuthSignInService.name);

  constructor(
    private readonly targets: OAuthTargetManager,
    private readonly states: OAuthStatesRepository,
    private readonly tokens: OAuthTokenManager,
    private readonly client: OAuthTokenClient,
    private readonly crypto: CredentialCryptoManager,
    private readonly review: McpServerReviewService,
    // Optional so a rig that builds the service by hand keeps working; the application always provides both.
    @Optional()
    @Inject(OAuthDiscoveryManager)
    private readonly discovery?: OAuthDiscoveryManager,
    @Optional()
    @Inject(OAUTH_SIGN_IN_LISTENER)
    private readonly listener?: OAuthSignInListener,
  ) {}

  async start(owner: OAuthOwner, options: OAuthStartOptions = {}): Promise<OAuthStartResult> {
    const config = await this.requireConfig(owner);
    const state = randomOAuthValue();
    const verifier = randomOAuthValue();
    const browser = randomOAuthValue();
    const stateHash = sha256Hex(state);
    const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);
    await this.states.replaceFor(owner, {
      stateHash,
      userId: owner.userId,
      installId: owner.kind === OAuthOwnerKind.INSTALL ? owner.id : null,
      serverId: owner.kind === OAuthOwnerKind.SERVER ? owner.id : null,
      verifierCiphertext: this.crypto.seal(
        verifier,
        owner.userId,
        `${OAUTH_VERIFIER_AAD_PREFIX}${stateHash}`,
      ).ciphertext,
      browserHash: sha256Hex(browser),
      connectRequestId: options.connectRequestId ?? null,
      issuer: config.issuer ?? null,
      expiresAt,
    });
    this.logger.log(`start: ${owner.kind} ${owner.id}`);
    return {
      authorizeUrl: buildAuthorizeUrl(config, {
        redirectUri: oauthRedirectUri(),
        state,
        challenge: pkceChallenge(verifier),
      }),
      expiresAt: expiresAt.toISOString(),
      cookie: { name: this.cookieName(stateHash), value: browser, maxAgeMs: OAUTH_STATE_TTL_MS },
    };
  }

  /** The provider's redirect. A bad request never throws: the browser goes back to the portal. */
  async complete(
    rawQuery: unknown,
    cookieHeader: string | undefined,
  ): Promise<OAuthCallbackOutcome> {
    const query = oauthCallbackQuerySchema.safeParse(rawQuery);
    if (!query.success) return this.expired();
    const record = await this.claimState(sha256Hex(query.data.state), cookieHeader);
    if (record === null) return this.expired();
    const owner = this.ownerOf(record);
    const target = await this.targets.load(owner);
    const config = target?.config ?? null;
    if (target === null || config === null) {
      await this.notify(record, target?.slug ?? '', 'FAILED');
      return this.expired();
    }
    const { code, error, iss } = query.data;
    const reason = await this.reasonFor(owner, config, record, { code, error, iss });
    await this.notify(record, target.slug, this.outcomeOf(reason, error));
    return {
      redirectTo: this.pageFor(owner, target.slug, reason, record.connectRequestId),
      clearCookie: this.cookieName(record.stateHash),
    };
  }

  private async reasonFor(
    owner: OAuthOwner,
    config: OAuthClientConfig,
    record: OAuthStateRecord,
    answer: { code: string | undefined; error: string | undefined; iss: string | undefined },
  ): Promise<OAuthCallbackReason | null> {
    if (answer.code === undefined || answer.error !== undefined) return OAuthCallbackReason.DENIED;
    // The settings are read again at the callback. If the issuer they name is no longer the one the user was
    // sent to (discovery changed in between), the code and verifier must not go to a different token address.
    if (this.issuerMismatch(record.issuer, config.issuer ?? undefined, true)) {
      this.logger.warn(
        `complete: ${owner.kind} ${owner.id} the sign-in settings changed meanwhile`,
      );
      return OAuthCallbackReason.FAILED;
    }
    if (this.issuerMismatch(record.issuer, answer.iss)) {
      this.logger.warn(`complete: ${owner.kind} ${owner.id} callback from a different issuer`);
      return OAuthCallbackReason.FAILED;
    }
    return this.connect(owner, config, record, answer.code);
  }

  /**
   * RFC 9207: when the provider says who answered, it must be the one we sent the user to. With `strict`, the
   * comparison is against the settings now in force and an absent side counts as different from a present one.
   */
  private issuerMismatch(
    expected: string | null,
    received: string | undefined,
    strict = false,
  ): boolean {
    return expected === null || received === undefined
      ? strict && expected !== (received ?? null)
      : canonicalAddress(expected) !== canonicalAddress(received);
  }

  /**
   * How a sign-in ended, for the connect request. Only the user saying no at the provider (`access_denied`, RFC 6749
   * 4.1.2.1) is DENIED, which a person may have meant as "Not now". Any other answer without a code (`server_error`,
   * `temporarily_unavailable`) and every failed check or exchange is FAILED: a technical failure must not hide the
   * platform from this chat.
   */
  private outcomeOf(
    reason: OAuthCallbackReason | null,
    error: string | undefined,
  ): OAuthSignInFinished['outcome'] {
    if (reason === null) return 'CONNECTED';
    return reason === OAuthCallbackReason.DENIED && error === PROVIDER_ACCESS_DENIED
      ? 'DENIED'
      : 'FAILED';
  }

  /** Tells the connect request that started this sign-in how it ended. Best effort: it never fails the redirect. */
  private async notify(
    record: OAuthStateRecord,
    slug: string,
    outcome: OAuthSignInFinished['outcome'],
  ): Promise<void> {
    if (record.connectRequestId === null || this.listener === undefined) return;
    try {
      await this.listener.onSignInFinished({
        connectRequestId: record.connectRequestId,
        userId: record.userId,
        slug,
        installId: record.installId,
        serverId: record.serverId,
        outcome,
      });
    } catch {
      this.logger.warn(`notify: the connect request ${record.connectRequestId} was not told`);
    }
  }

  private async requireConfig(owner: OAuthOwner): Promise<OAuthClientConfig> {
    const target = await this.targets.load(owner);
    if (target === null) throw this.targetNotFound(owner);
    if (!target.usesOAuth) {
      throw new BadRequestException({
        message: 'This plugin or server does not sign in with OAuth',
        errorCode: OAuthErrorCode.NOT_SUPPORTED,
      });
    }
    if (target.config === null || !this.hasUsableUrls(target.config)) {
      throw new ConflictException({
        message: 'Sign-in is not set up for this plugin or server',
        errorCode: OAuthErrorCode.NOT_CONFIGURED,
      });
    }
    return target.config;
  }

  private hasUsableUrls(config: OAuthClientConfig): boolean {
    try {
      assertPublicUrl(config.authorizeUrl, { allowedPorts: EGRESS_ALLOWED_PORTS });
      assertPublicUrl(config.tokenUrl, { allowedPorts: EGRESS_ALLOWED_PORTS });
      return true;
    } catch {
      return false;
    }
  }

  /** The record, spent, when it exists, is in time and came back in the browser that started it. */
  private async claimState(
    stateHash: string,
    cookieHeader: string | undefined,
  ): Promise<OAuthStateRecord | null> {
    const record = await this.states.find(stateHash);
    if (record === null || record.expiresAt.getTime() <= Date.now()) return null;
    const cookie = readCookie(cookieHeader, this.cookieName(stateHash));
    if (cookie === null || !constantTimeEqual(sha256Hex(cookie), record.browserHash)) {
      this.logger.warn('claimState: callback from a browser that did not start the sign-in');
      return null;
    }
    return (await this.states.consume(stateHash)) ? record : null;
  }

  /** Trades the code for tokens and stores them. Null on success, otherwise the reason. */
  private async connect(
    owner: OAuthOwner,
    config: OAuthClientConfig,
    record: OAuthStateRecord,
    code: string,
  ): Promise<OAuthCallbackReason | null> {
    const verifier = this.crypto.open(
      record.verifierCiphertext,
      record.userId,
      `${OAUTH_VERIFIER_AAD_PREFIX}${record.stateHash}`,
    );
    if (verifier === null) return OAuthCallbackReason.FAILED;
    try {
      const tokens = await this.client.exchangeCode(config, {
        code,
        verifier,
        redirectUri: oauthRedirectUri(),
      });
      await this.tokens.store(owner, tokens);
    } catch (error) {
      this.logger.warn(`connect: ${owner.kind} ${owner.id} sign-in failed`);
      await this.forgetRefusedClient(config, error);
      return OAuthCallbackReason.FAILED;
    }
    this.logger.log(`connect: ${owner.kind} ${owner.id} signed in`);
    if (owner.kind === OAuthOwnerKind.SERVER) await this.readTools(owner);
    return null;
  }

  /** The provider no longer knows our registered client: forget it, so the next try registers a fresh one. */
  private async forgetRefusedClient(config: OAuthClientConfig, error: unknown): Promise<void> {
    if (this.discovery === undefined || config.resource === undefined) return;
    if (!(error instanceof OAuthTokenError) || !error.detail.endsWith(OAUTH_INVALID_CLIENT)) return;
    try {
      await this.discovery.forget(config.resource);
    } catch {
      this.logger.warn('forgetRefusedClient: the stored registration could not be cleared');
    }
  }

  /** A server could not list its tools before sign-in. A failure here leaves the Refresh button. */
  private async readTools(owner: OAuthOwner): Promise<void> {
    try {
      await this.review.refresh(owner.userId, owner.id);
    } catch {
      this.logger.warn(`readTools: server=${owner.id} could not list tools after sign-in`);
    }
  }

  private ownerOf(record: OAuthStateRecord): OAuthOwner {
    return record.installId === null
      ? { kind: OAuthOwnerKind.SERVER, userId: record.userId, id: record.serverId ?? '' }
      : { kind: OAuthOwnerKind.INSTALL, userId: record.userId, id: record.installId };
  }

  /** A relative path built from our own values only, so the redirect cannot leave the portal. */
  private pageFor(
    owner: OAuthOwner,
    slug: string,
    reason: OAuthCallbackReason | null,
    connectRequestId: string | null,
  ): string {
    const result = reason === null ? 'connected=1' : `connected=0&reason=${reason}`;
    // A sign-in started from the chat card ends on a page the browser tab can close.
    if (connectRequestId !== null) {
      return `${OAUTH_CONNECTED_PAGE}?slug=${encodeURIComponent(slug)}&${result}`;
    }
    return owner.kind === OAuthOwnerKind.INSTALL
      ? `${OAUTH_CATALOG_PAGE}/${encodeURIComponent(slug)}?${result}`
      : `${OAUTH_SERVERS_PAGE}?${result}&server=${encodeURIComponent(owner.id)}`;
  }

  private expired(): OAuthCallbackOutcome {
    return {
      redirectTo: `${OAUTH_CATALOG_PAGE}?connected=0&reason=${OAuthCallbackReason.EXPIRED}`,
      clearCookie: null,
    };
  }

  private cookieName(stateHash: string): string {
    return `${OAUTH_COOKIE_PREFIX}${stateHash.slice(0, OAUTH_COOKIE_NAME_HASH_LENGTH)}`;
  }

  private targetNotFound(owner: OAuthOwner): NotFoundException {
    return owner.kind === OAuthOwnerKind.INSTALL
      ? installNotFound()
      : new NotFoundException({
          message: 'MCP server not found',
          errorCode: McpErrorCode.SERVER_NOT_FOUND,
        });
  }
}
