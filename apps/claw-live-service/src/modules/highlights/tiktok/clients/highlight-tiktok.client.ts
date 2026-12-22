import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { HighlightGoogleHttpClient } from '../../youtube/clients/highlight-google-http.client';
import { HighlightGoogleMethod } from '../../youtube/enums/highlight-google-method.enum';
import type { HighlightGoogleResponse } from '../../youtube/types/highlight-google.types';
import {
  HIGHLIGHT_TIKTOK_CODE_PATTERN,
  HIGHLIGHT_TIKTOK_ENDPOINTS,
  HIGHLIGHT_TIKTOK_TIMINGS,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import {
  highlightTiktokCreatorSchema,
  highlightTiktokEnvelopeSchema,
  highlightTiktokInitSchema,
  highlightTiktokStatusSchema,
  highlightTiktokTokenSchema,
  highlightTiktokUserSchema,
} from '../schemas/highlight-tiktok.schema';
import type {
  HighlightTiktokCreator,
  HighlightTiktokEndpoints,
  HighlightTiktokInitRequest,
  HighlightTiktokPostStatusAnswer,
  HighlightTiktokResult,
  HighlightTiktokTimings,
  HighlightTiktokTokens,
} from '../types/highlight-tiktok.types';

/**
 * The TikTok API (Login Kit and Content Posting API). Every call goes through the same bounded,
 * redirect-free, never-logging door as Google's. An answer is REFUSED only when TikTok itself said
 * so below HTTP 500; anything else that is not a readable success is UNKNOWN.
 */
@Injectable()
export class HighlightTiktokClient {
  constructor(
    private readonly http: HighlightGoogleHttpClient,
    @Inject(HIGHLIGHT_TIKTOK_ENDPOINTS) private readonly endpoints: HighlightTiktokEndpoints,
    @Inject(HIGHLIGHT_TIKTOK_TIMINGS) private readonly timings: HighlightTiktokTimings,
  ) {}

  exchangeCode(form: {
    clientKey: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
  }): Promise<HighlightTiktokResult<HighlightTiktokTokens>> {
    return this.token({
      client_key: form.clientKey,
      client_secret: form.clientSecret,
      code: form.code,
      grant_type: 'authorization_code',
      redirect_uri: form.redirectUri,
    });
  }

  refresh(form: {
    clientKey: string;
    clientSecret: string;
    refreshToken: string;
  }): Promise<HighlightTiktokResult<HighlightTiktokTokens>> {
    return this.token({
      client_key: form.clientKey,
      client_secret: form.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: form.refreshToken,
    });
  }

  /** Best effort: the user can also remove the app inside TikTok. */
  async revoke(clientKey: string, clientSecret: string, accessToken: string): Promise<boolean> {
    const response = await this.form('/v2/oauth/revoke/', {
      client_key: clientKey,
      client_secret: clientSecret,
      token: accessToken,
    });
    return response?.status === 200;
  }

  async userInfo(
    accessToken: string,
  ): Promise<HighlightTiktokResult<{ openId: string; nickname: string }>> {
    const answer = this.read(
      await this.send(
        HighlightGoogleMethod.GET,
        '/v2/user/info/?fields=open_id,display_name',
        accessToken,
      ),
      highlightTiktokUserSchema,
    );
    if (answer.kind !== HighlightTiktokResultKind.OK) return answer;
    const { open_id: openId, display_name: nickname } = answer.value.user;
    return { kind: HighlightTiktokResultKind.OK, value: { openId, nickname } };
  }

  async creatorInfo(accessToken: string): Promise<HighlightTiktokResult<HighlightTiktokCreator>> {
    const answer = this.read(
      await this.send(
        HighlightGoogleMethod.POST,
        '/v2/post/publish/creator_info/query/',
        accessToken,
      ),
      highlightTiktokCreatorSchema,
    );
    if (answer.kind !== HighlightTiktokResultKind.OK) return answer;
    const creator = answer.value;
    return {
      kind: HighlightTiktokResultKind.OK,
      value: {
        nickname: creator.creator_nickname,
        username: creator.creator_username,
        avatarUrl: creator.creator_avatar_url ?? null,
        privacyOptions: creator.privacy_level_options,
        commentDisabled: creator.comment_disabled,
        duetDisabled: creator.duet_disabled,
        stitchDisabled: creator.stitch_disabled,
        maxVideoDurationSeconds: creator.max_video_post_duration_sec,
      },
    };
  }

  /** Direct post, with TikTok pulling the video from our address. */
  async initPost(
    accessToken: string,
    post: HighlightTiktokInitRequest,
  ): Promise<HighlightTiktokResult<string>> {
    const body = {
      post_info: {
        title: post.title,
        privacy_level: post.privacyLevel,
        disable_comment: !post.allowComment,
        disable_duet: !post.allowDuet,
        disable_stitch: !post.allowStitch,
        brand_content_toggle: post.brandedContent,
        brand_organic_toggle: post.yourBrand,
      },
      source_info: { source: 'PULL_FROM_URL', video_url: post.videoUrl },
    };
    const answer = this.read(
      await this.send(
        HighlightGoogleMethod.POST,
        '/v2/post/publish/video/init/',
        accessToken,
        body,
      ),
      highlightTiktokInitSchema,
    );
    return answer.kind === HighlightTiktokResultKind.OK
      ? { kind: answer.kind, value: answer.value.publish_id }
      : answer;
  }

  async postStatus(
    accessToken: string,
    publishId: string,
  ): Promise<HighlightTiktokResult<HighlightTiktokPostStatusAnswer>> {
    const answer = this.read(
      await this.send(HighlightGoogleMethod.POST, '/v2/post/publish/status/fetch/', accessToken, {
        publish_id: publishId,
      }),
      highlightTiktokStatusSchema,
    );
    if (answer.kind !== HighlightTiktokResultKind.OK) return answer;
    const { status, fail_reason: failReason, publicaly_available_post_id: posts } = answer.value;
    const postId = posts?.at(0);
    return {
      kind: HighlightTiktokResultKind.OK,
      value: {
        status,
        failReason: failReason === undefined ? null : this.word(failReason),
        postId: postId === undefined ? null : String(postId),
      },
    };
  }

  private async token(
    fields: Record<string, string>,
  ): Promise<HighlightTiktokResult<HighlightTiktokTokens>> {
    const response = await this.form('/v2/oauth/token/', fields);
    if (response === null || response.status >= 500) {
      return { kind: HighlightTiktokResultKind.UNKNOWN };
    }
    const json = this.json(response.text);
    const tokens = highlightTiktokTokenSchema.safeParse(json);
    if (!tokens.success) {
      const code = this.errorCode(json);
      return code === null
        ? { kind: HighlightTiktokResultKind.UNKNOWN }
        : { kind: HighlightTiktokResultKind.REFUSED, code };
    }
    return {
      kind: HighlightTiktokResultKind.OK,
      value: {
        accessToken: tokens.data.access_token,
        refreshToken: tokens.data.refresh_token,
        expiresInSeconds: tokens.data.expires_in,
        openId: tokens.data.open_id,
        scopes: tokens.data.scope.split(/[\s,]+/u).filter((scope) => scope !== ''),
      },
    };
  }

  private form(
    path: string,
    fields: Record<string, string>,
  ): Promise<HighlightGoogleResponse | null> {
    return this.http.send({
      url: `${this.endpoints.apiOrigin}${path}`,
      allowedBase: this.endpoints.apiOrigin,
      method: HighlightGoogleMethod.POST,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      timeoutMs: this.timings.requestTimeoutMs,
    });
  }

  private send(
    method: HighlightGoogleMethod,
    path: string,
    accessToken: string,
    body?: object,
  ): Promise<HighlightGoogleResponse | null> {
    return this.http.send({
      url: `${this.endpoints.apiOrigin}${path}`,
      allowedBase: this.endpoints.apiOrigin,
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json; charset=UTF-8',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      timeoutMs: this.timings.requestTimeoutMs,
    });
  }

  private read<T>(
    response: HighlightGoogleResponse | null,
    schema: z.ZodType<T>,
  ): HighlightTiktokResult<T> {
    if (response === null || response.status >= 500) {
      return { kind: HighlightTiktokResultKind.UNKNOWN };
    }
    const json = this.json(response.text);
    const code = this.errorCode(json);
    if (code !== null && code !== 'ok') return { kind: HighlightTiktokResultKind.REFUSED, code };
    const envelope = highlightTiktokEnvelopeSchema.safeParse(json);
    const data = schema.safeParse(envelope.success ? envelope.data.data : undefined);
    return code === 'ok' && response.status < 300 && data.success
      ? { kind: HighlightTiktokResultKind.OK, value: data.data }
      : { kind: HighlightTiktokResultKind.UNKNOWN };
  }

  /** `error.code` of an API answer, or the `error` word of an OAuth one. */
  private errorCode(json: unknown): string | null {
    const envelope = highlightTiktokEnvelopeSchema.safeParse(json);
    const error = envelope.success ? envelope.data.error : undefined;
    if (error === undefined) return null;
    return this.word(typeof error === 'string' ? error : error.code);
  }

  private word(value: string): string {
    return HIGHLIGHT_TIKTOK_CODE_PATTERN.test(value) ? value : 'unreadable';
  }

  private json(value: string): unknown {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
}
