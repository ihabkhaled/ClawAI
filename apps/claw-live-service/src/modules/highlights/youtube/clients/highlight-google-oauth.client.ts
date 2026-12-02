import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from '../constants/highlight-youtube.constants';
import { HIGHLIGHT_STATUS_BAD_REQUEST } from '../constants/highlight-youtube-http.constants';
import { HighlightGoogleMethod } from '../enums/highlight-google-method.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import {
  highlightTokenInfoSchema,
  highlightTokenResponseSchema,
} from '../schemas/highlight-google.schema';
import type {
  HighlightCodeExchange,
  HighlightGoogleEndpoints,
  HighlightGoogleResponse,
  HighlightGoogleTokens,
  HighlightTokenRefresh,
  HighlightYoutubeResult,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';
import { highlightJson } from '../utilities/highlight-google-parse.utility';
import {
  highlightFailed,
  highlightOk,
  highlightRefusal,
  isHighlightSuccessStatus,
} from '../utilities/highlight-google-result.utility';
import { HighlightGoogleHttpClient } from './highlight-google-http.client';

/** Google's token and revoke endpoints. A log line carries a status and a reason word only. */
@Injectable()
export class HighlightGoogleOauthClient {
  private readonly logger = new Logger(HighlightGoogleOauthClient.name);

  constructor(
    private readonly http: HighlightGoogleHttpClient,
    @Inject(HIGHLIGHT_YOUTUBE_ENDPOINTS) private readonly endpoints: HighlightGoogleEndpoints,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
  ) {}

  exchangeCode(
    exchange: HighlightCodeExchange,
  ): Promise<HighlightYoutubeResult<HighlightGoogleTokens>> {
    return this.token('code exchange', {
      grant_type: 'authorization_code',
      client_id: exchange.clientId,
      client_secret: exchange.clientSecret,
      redirect_uri: exchange.redirectUri,
      code: exchange.code,
      code_verifier: exchange.codeVerifier,
    });
  }

  refresh(refresh: HighlightTokenRefresh): Promise<HighlightYoutubeResult<HighlightGoogleTokens>> {
    return this.token('token refresh', {
      grant_type: 'refresh_token',
      client_id: refresh.clientId,
      client_secret: refresh.clientSecret,
      refresh_token: refresh.refreshToken,
    });
  }

  /** True when the grant is gone: revoked now, or Google no longer knows the token. */
  async revoke(token: string): Promise<boolean> {
    const response = await this.form(this.endpoints.revokeUrl, { token });
    return response === null
      ? false
      : isHighlightSuccessStatus(response.status) ||
          response.status === HIGHLIGHT_STATUS_BAD_REQUEST;
  }

  /**
   * The scopes Google says an access token carries, or null when it could not be checked. The one
   * call of the experimental download permission (ADR-237 note): the token goes in the POST body,
   * never in an address, and nothing but the caller's yes or no is logged.
   */
  async tokenScopes(accessToken: string): Promise<string[] | null> {
    const response = await this.form(this.endpoints.tokenInfoUrl, { access_token: accessToken });
    if (response === null || !isHighlightSuccessStatus(response.status)) return null;
    const parsed = highlightTokenInfoSchema.safeParse(highlightJson(response.text));
    return parsed.success
      ? (parsed.data.scope ?? '').split(' ').filter((scope) => scope !== '')
      : null;
  }

  private async token(
    step: string,
    fields: Record<string, string>,
  ): Promise<HighlightYoutubeResult<HighlightGoogleTokens>> {
    const response = await this.form(this.endpoints.tokenUrl, fields);
    if (response === null || !isHighlightSuccessStatus(response.status)) {
      const refusal = highlightRefusal(response);
      this.logger.warn(
        `${step} refused status=${String(response?.status ?? 0)} reason=${refusal.reason ?? 'none'}`,
      );
      return refusal;
    }
    const parsed = highlightTokenResponseSchema.safeParse(highlightJson(response.text));
    if (!parsed.success) return highlightFailed(HighlightYoutubeFailure.UNRECOGNIZED);
    return highlightOk({
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token ?? null,
      expiresInSeconds: parsed.data.expires_in,
      scopes: (parsed.data.scope ?? '').split(' ').filter((scope) => scope !== ''),
    });
  }

  private form(
    url: string,
    fields: Record<string, string>,
  ): Promise<HighlightGoogleResponse | null> {
    return this.http.send({
      url,
      allowedBase: url,
      method: HighlightGoogleMethod.POST,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      timeoutMs: this.timings.requestTimeoutMs,
    });
  }
}
