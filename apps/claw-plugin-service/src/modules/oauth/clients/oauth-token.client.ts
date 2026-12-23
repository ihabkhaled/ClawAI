import { Injectable } from '@nestjs/common';

import { OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';
import { EgressError } from '../../egress/errors/egress.error';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { type EgressResponse } from '../../egress/types/egress.types';
import {
  OAUTH_INVALID_CLIENT,
  OAUTH_INVALID_GRANT,
  OAUTH_TOKEN_RESPONSE_MAX_BYTES,
  OAUTH_TOKEN_TIMEOUT_MS,
} from '../constants/oauth.constants';
import { OAuthTokenError } from '../errors/oauth-token.error';
import {
  oauthTokenErrorSchema,
  oauthTokenResponseSchema,
} from '../schemas/oauth-token-response.schema';
import {
  type OAuthClientConfig,
  type OAuthCodeExchange,
  type OAuthTokenSet,
} from '../types/oauth.types';
import { buildTokenRequest } from '../utilities/build-token-request.utility';
import { parseJson } from '../utilities/parse-json.utility';

/**
 * The two calls to a provider's token endpoint. The URL was named by a manifest or a user, so it goes
 * through SafeEgressManager (public address, pinned, no redirect, size and time caps). Nothing here
 * logs, and no error carries a code, a token or a response body.
 */
@Injectable()
export class OAuthTokenClient {
  constructor(private readonly egress: SafeEgressManager) {}

  exchangeCode(config: OAuthClientConfig, input: OAuthCodeExchange): Promise<OAuthTokenSet> {
    return this.post(config, {
      grant_type: 'authorization_code',
      code: input.code,
      ...(config.usePkce === false ? {} : { code_verifier: input.verifier }),
      redirect_uri: input.redirectUri,
    });
  }

  refresh(config: OAuthClientConfig, refreshToken: string): Promise<OAuthTokenSet> {
    return this.post(config, { grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  /**
   * RFC 7009. True when the provider took the request (it answers 200 even for a token it no longer
   * knows). Never throws: revoking is best effort and must not block a disconnect.
   */
  async revoke(
    config: OAuthClientConfig,
    token: string,
    hint: 'refresh_token' | 'access_token',
  ): Promise<boolean> {
    if (config.revocationUrl === undefined || config.revocationUrl === null) return false;
    const { body, headers } = buildTokenRequest(config, { token, token_type_hint: hint });
    try {
      const response = await this.send(config.revocationUrl, body, headers);
      return response.status === 200;
    } catch {
      return false;
    }
  }

  private async post(
    config: OAuthClientConfig,
    form: Record<string, string>,
  ): Promise<OAuthTokenSet> {
    const { body, headers } = buildTokenRequest(config, form);
    const response = await this.send(config.tokenUrl, body, headers);
    if (response.status !== 200) throw this.refusal(response);
    const parsed = oauthTokenResponseSchema.safeParse(parseJson(response.body));
    if (!parsed.success) {
      throw new OAuthTokenError(OAuthTokenFailureKind.UNAVAILABLE, 'unusable token response');
    }
    return {
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token ?? null,
      expiresInSeconds: parsed.data.expires_in ?? null,
    };
  }

  private async send(
    url: string,
    body: string,
    headers: Record<string, string>,
  ): Promise<EgressResponse> {
    try {
      return await this.egress.request({
        url,
        method: 'POST',
        headers,
        body,
        timeoutMs: OAUTH_TOKEN_TIMEOUT_MS,
        maxResponseBytes: OAUTH_TOKEN_RESPONSE_MAX_BYTES,
      });
    } catch (error) {
      throw new OAuthTokenError(
        OAuthTokenFailureKind.UNAVAILABLE,
        error instanceof EgressError ? error.code : 'request failed',
      );
    }
  }

  private refusal(response: EgressResponse): OAuthTokenError {
    const parsed = oauthTokenErrorSchema.safeParse(parseJson(response.body));
    const dead = parsed.success && parsed.data.error === OAUTH_INVALID_GRANT;
    // Only the error code, never the description or the body: a provider may echo what we sent.
    const code =
      parsed.success && parsed.data.error === OAUTH_INVALID_CLIENT ? OAUTH_INVALID_CLIENT : null;
    return new OAuthTokenError(
      dead ? OAuthTokenFailureKind.REJECTED : OAuthTokenFailureKind.UNAVAILABLE,
      code === null
        ? `status ${String(response.status)}`
        : `status ${String(response.status)} ${code}`,
    );
  }
}
