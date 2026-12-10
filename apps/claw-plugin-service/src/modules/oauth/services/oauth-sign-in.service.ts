import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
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
  OAUTH_COOKIE_NAME_HASH_LENGTH,
  OAUTH_COOKIE_PREFIX,
  OAUTH_SERVERS_PAGE,
  OAUTH_STATE_TTL_MS,
  OAUTH_VERIFIER_AAD_PREFIX,
} from '../constants/oauth.constants';
import { OAuthTargetManager } from '../managers/oauth-target.manager';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import { OAuthStatesRepository } from '../repositories/oauth-states.repository';
import { oauthCallbackQuerySchema } from '../schemas/oauth-callback.schema';
import {
  type OAuthCallbackOutcome,
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthStartResult,
  type OAuthStateRecord,
} from '../types/oauth.types';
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
  ) {}

  async start(owner: OAuthOwner): Promise<OAuthStartResult> {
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
    if (target === null || config === null) return this.expired();
    const { code, error } = query.data;
    const reason =
      code === undefined || error !== undefined
        ? OAuthCallbackReason.DENIED
        : await this.connect(owner, config, record, code);
    return {
      redirectTo: this.pageFor(owner, target.slug, reason),
      clearCookie: this.cookieName(record.stateHash),
    };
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
    } catch {
      this.logger.warn(`connect: ${owner.kind} ${owner.id} sign-in failed`);
      return OAuthCallbackReason.FAILED;
    }
    this.logger.log(`connect: ${owner.kind} ${owner.id} signed in`);
    if (owner.kind === OAuthOwnerKind.SERVER) await this.readTools(owner);
    return null;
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
  private pageFor(owner: OAuthOwner, slug: string, reason: OAuthCallbackReason | null): string {
    const result = reason === null ? 'connected=1' : `connected=0&reason=${reason}`;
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
