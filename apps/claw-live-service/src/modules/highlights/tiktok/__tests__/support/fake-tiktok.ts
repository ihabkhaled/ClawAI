import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { HighlightTiktokEndpoints } from '../../types/highlight-tiktok.types';

/**
 * A fake TikTok on 127.0.0.1: token, revoke, user info, creator info, direct post init and status,
 * with queued faults per route. No spec ever calls the real TikTok.
 */
export type FakeTiktokRoute = 'token' | 'revoke' | 'user' | 'creator' | 'init' | 'status';

export type FakeTiktokFault = {
  /** HTTP status to answer; 0 drops the connection. */
  status: number;
  /** TikTok's `error.code`. */
  code?: string;
  body?: string;
};

export type FakeTiktokInit = {
  authorization: string;
  postInfo: Record<string, unknown>;
  sourceInfo: Record<string, unknown>;
  publishId: string;
};

export type FakeTiktokStatus = { status: string; failReason?: string; postId?: number };

export class FakeTiktok {
  readonly clientSecret = 'fake-tiktok-secret';
  readonly codes = new Map<string, { openId: string; scope?: string }>();
  readonly refreshTokens = new Map<string, string>();
  readonly accessTokens = new Map<string, string>();
  readonly revoked: string[] = [];
  readonly refreshes: string[] = [];
  readonly inits: FakeTiktokInit[] = [];
  readonly statuses = new Map<string, FakeTiktokStatus>();
  readonly calls: FakeTiktokRoute[] = [];
  creator = {
    creator_nickname: 'Alice on TikTok',
    creator_username: 'alice.tt',
    creator_avatar_url: 'https://example.test/a.jpg',
    privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: true,
    max_video_post_duration_sec: 600,
  };
  private readonly faults = new Map<FakeTiktokRoute, FakeTiktokFault[]>();
  private counter = 0;
  private server!: Server;
  origin = '';

  async start(): Promise<void> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => this.handle(request, response, Buffer.concat(chunks).toString()));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.origin = `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  endpoints(): HighlightTiktokEndpoints {
    return { authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/', apiOrigin: this.origin };
  }

  fault(route: FakeTiktokRoute, ...faults: FakeTiktokFault[]): void {
    this.faults.set(route, [...(this.faults.get(route) ?? []), ...faults]);
  }

  count(route: FakeTiktokRoute): number {
    return this.calls.filter((entry) => entry === route).length;
  }

  private handle(request: IncomingMessage, response: ServerResponse, body: string): void {
    const route = this.routeOf(request.url ?? '');
    if (route === null) {
      response.writeHead(404).end();
      return;
    }
    this.calls.push(route);
    const fault = this.faults.get(route)?.shift();
    if (fault !== undefined) {
      if (fault.status === 0) {
        request.socket.destroy();
        return;
      }
      const error = { code: fault.code ?? 'internal_error', message: 'nope', log_id: 'x' };
      this.json(response, fault.status, fault.body ?? { data: {}, error });
      return;
    }
    this.answer(route, request, response, body);
  }

  private routeOf(url: string): FakeTiktokRoute | null {
    const path = new URL(url, 'http://fake').pathname;
    const routes: Record<string, FakeTiktokRoute> = {
      '/v2/oauth/token/': 'token',
      '/v2/oauth/revoke/': 'revoke',
      '/v2/user/info/': 'user',
      '/v2/post/publish/creator_info/query/': 'creator',
      '/v2/post/publish/video/init/': 'init',
      '/v2/post/publish/status/fetch/': 'status',
    };
    return new Map(Object.entries(routes)).get(path) ?? null;
  }

  private answer(
    route: FakeTiktokRoute,
    request: IncomingMessage,
    response: ServerResponse,
    body: string,
  ): void {
    const authorization = request.headers.authorization ?? '';
    const openId = this.accessTokens.get(authorization.replace('Bearer ', ''));
    const ok = { code: 'ok', message: '', log_id: 'x' };
    if (route === 'token') {
      this.token(response, new URLSearchParams(body));
    } else if (route === 'revoke') {
      this.revoked.push(new URLSearchParams(body).get('token') ?? '');
      this.json(response, 200, {});
    } else if (openId === undefined) {
      this.json(response, 401, { error: { code: 'access_token_invalid' } });
    } else if (route === 'user') {
      const user = { open_id: openId, display_name: this.creator.creator_nickname };
      this.json(response, 200, { data: { user }, error: ok });
    } else if (route === 'creator') {
      this.json(response, 200, { data: this.creator, error: ok });
    } else if (route === 'init') {
      this.counter += 1;
      const publishId = `pub-${String(this.counter)}`;
      const parsed = JSON.parse(body) as {
        post_info: Record<string, unknown>;
        source_info: Record<string, unknown>;
      };
      this.inits.push({
        authorization,
        publishId,
        postInfo: parsed.post_info,
        sourceInfo: parsed.source_info,
      });
      this.json(response, 200, { data: { publish_id: publishId }, error: ok });
    } else {
      const publishId = (JSON.parse(body) as { publish_id: string }).publish_id;
      const found = this.statuses.get(publishId) ?? { status: 'PROCESSING_DOWNLOAD' };
      this.json(response, 200, {
        data: {
          status: found.status,
          ...(found.failReason === undefined ? {} : { fail_reason: found.failReason }),
          ...(found.postId === undefined ? {} : { publicaly_available_post_id: [found.postId] }),
        },
        error: ok,
      });
    }
  }

  private token(response: ServerResponse, form: URLSearchParams): void {
    if (form.get('client_secret') !== this.clientSecret) {
      this.json(response, 200, { error: 'invalid_client', error_description: 'bad secret' });
      return;
    }
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const previous = form.get('refresh_token') ?? '';
    const code = this.codes.get(form.get('code') ?? '');
    const openId = isRefresh ? this.refreshTokens.get(previous) : code?.openId;
    if (openId === undefined) {
      this.json(response, 200, { error: 'invalid_grant', error_description: 'gone' });
      return;
    }
    if (isRefresh) {
      this.refreshes.push(previous);
      // A refresh token works once: TikTok rotates it on every refresh.
      this.refreshTokens.delete(previous);
    } else {
      this.codes.delete(form.get('code') ?? '');
    }
    this.counter += 1;
    const access = `access-${String(this.counter)}`;
    const refresh = `refresh-${String(this.counter)}`;
    this.accessTokens.set(access, openId);
    this.refreshTokens.set(refresh, openId);
    this.json(response, 200, {
      access_token: access,
      expires_in: 7200,
      refresh_token: refresh,
      refresh_expires_in: 15_552_000,
      open_id: openId,
      scope: code?.scope ?? 'user.info.basic,video.publish',
      token_type: 'Bearer',
    });
  }

  private json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
  }
}
