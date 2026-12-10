import { Injectable } from '@nestjs/common';

import { OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';
import { EgressError } from '../../egress/errors/egress.error';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { type EgressResponse } from '../../egress/types/egress.types';
import {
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
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
      client_id: config.clientId,
    });
  }

  refresh(config: OAuthClientConfig, refreshToken: string): Promise<OAuthTokenSet> {
    return this.post(config, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: config.clientId,
    });
  }

  private async post(
    config: OAuthClientConfig,
    form: Record<string, string>,
  ): Promise<OAuthTokenSet> {
    const response = await this.send(config.tokenUrl, new URLSearchParams(form).toString());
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

  private async send(url: string, body: string): Promise<EgressResponse> {
    try {
      return await this.egress.request({
        url,
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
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
    return new OAuthTokenError(
      dead ? OAuthTokenFailureKind.REJECTED : OAuthTokenFailureKind.UNAVAILABLE,
      `status ${String(response.status)}`,
    );
  }
}
