import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { HighlightGoogleEndpoints } from '../../types/highlight-google.types';

/**
 * A fake Google on 127.0.0.1: token, revoke, channels.list, videos.list, liveBroadcasts.list and the
 * resumable upload protocol, with queued faults per route. No spec ever calls the real Google.
 */
export const FAKE_UPLOAD_SCOPES =
  'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

export type FakeRoute =
  | 'token'
  | 'revoke'
  | 'tokeninfo'
  | 'channels'
  | 'videos'
  | 'playlistitems'
  | 'livebroadcasts'
  | 'init'
  | 'chunk'
  | 'query';

export type FakeFault = {
  /** HTTP status to answer instead; 0 drops the connection. */
  status: number;
  reason?: string;
  headers?: Record<string, string>;
  body?: string;
  /** For a chunk: keep the bytes (and finish the video) before the fault answers. */
  store?: boolean;
};

export type FakeGrant = {
  channelId: string | null;
  channelTitle?: string;
  scopes?: string;
  /** What the token check answers when it differs from the scopes the token endpoint named. */
  tokenInfoScopes?: string;
  refreshToken?: string | null;
};

export type FakeSession = {
  id: string;
  total: number;
  received: Buffer[];
  length: number;
  metadata: Record<string, unknown>;
  query: URLSearchParams;
  videoId: string | null;
  gone: boolean;
};

export type FakeVideo = {
  uploadStatus: string;
  privacyStatus: string;
  processingStatus?: string;
  /** The channel that owns the video, answered for part=snippet. */
  channelId?: string;
  /** The title the uploads playlist shows for it. */
  title?: string;
  /** ISO 8601 length answered for part=contentDetails (`P0D` is a live stream). */
  duration?: string;
};

export type FakeSeen = {
  route: FakeRoute;
  authorization: string | null;
  contentRange: string | null;
  contentLength: string | null;
  bytes: number;
  /** The query string, to prove which playlist and token a read named. */
  search: string;
};

export class FakeGoogle {
  readonly codes = new Map<string, FakeGrant & { challenge?: string }>();
  readonly refreshTokens = new Map<string, FakeGrant>();
  readonly accessTokens = new Map<string, FakeGrant>();
  readonly revoked: string[] = [];
  /** The raw bodies and query strings the token check arrived with. */
  readonly tokenInfoBodies: string[] = [];
  readonly tokenInfoUrls: string[] = [];
  readonly sessions: FakeSession[] = [];
  readonly videos = new Map<string, FakeVideo>();
  /** Each channel's uploads playlist, newest first. An id with no `videos` entry is a deleted video. */
  readonly uploads = new Map<string, string[]>();
  /** Each channel's completed broadcasts. A broadcast has the id of its video. */
  readonly broadcasts = new Map<string, string[]>();
  readonly seen: FakeSeen[] = [];
  readonly clientSecret = 'fake-client-secret';
  rotateRefreshTo: string | null = null;
  locationOverride: string | null = null;
  private readonly faults = new Map<FakeRoute, FakeFault[]>();
  private counter = 0;
  private server!: Server;
  origin = '';

  async start(): Promise<void> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => this.handle(request, response, Buffer.concat(chunks)));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.origin = `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  endpoints(): HighlightGoogleEndpoints {
    return {
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: `${this.origin}/token`,
      revokeUrl: `${this.origin}/revoke`,
      tokenInfoUrl: `${this.origin}/tokeninfo`,
      apiOrigin: this.origin,
      uploadOrigin: this.origin,
    };
  }

  fault(route: FakeRoute, ...faults: FakeFault[]): void {
    this.faults.set(route, [...(this.faults.get(route) ?? []), ...faults]);
  }

  calls(route: FakeRoute): FakeSeen[] {
    return this.seen.filter((entry) => entry.route === route);
  }

  /** A working refresh token for a channel, as if connected earlier. */
  grant(refreshToken: string, channelId: string): void {
    this.refreshTokens.set(refreshToken, { channelId, channelTitle: `Channel ${channelId}` });
  }

  uploadedBytes(index = 0): Buffer {
    return Buffer.concat(this.sessions.at(index)?.received ?? []);
  }

  private handle(request: IncomingMessage, response: ServerResponse, body: Buffer): void {
    const url = new URL(request.url ?? '/', this.origin);
    const route = this.routeOf(request, url);
    if (route === null) {
      this.send(response, 404, {});
      return;
    }
    this.seen.push({
      route,
      authorization: request.headers.authorization ?? null,
      contentRange: request.headers['content-range'] ?? null,
      contentLength: request.headers['content-length'] ?? null,
      bytes: body.length,
      search: url.search,
    });
    const fault = this.faults.get(route)?.shift();
    if (fault !== undefined) {
      if (fault.store === true) this.store(url, request, body);
      if (fault.status === 0) {
        response.destroy();
        return;
      }
      response.writeHead(fault.status, fault.headers ?? {});
      response.end(
        fault.body ??
          (fault.reason === undefined
            ? ''
            : JSON.stringify(
                route === 'token'
                  ? { error: fault.reason }
                  : { error: { errors: [{ reason: fault.reason }] } },
              )),
      );
      return;
    }
    this.answer(route, request, url, body, response);
  }

  private routeOf(request: IncomingMessage, url: URL): FakeRoute | null {
    if (url.pathname === '/token') return 'token';
    if (url.pathname === '/revoke') return 'revoke';
    if (url.pathname === '/tokeninfo') return 'tokeninfo';
    if (url.pathname === '/youtube/v3/channels') return 'channels';
    if (url.pathname === '/youtube/v3/videos') return 'videos';
    if (url.pathname === '/youtube/v3/playlistItems') return 'playlistitems';
    if (url.pathname === '/youtube/v3/liveBroadcasts') return 'livebroadcasts';
    if (url.pathname !== '/upload/youtube/v3/videos') return null;
    if (request.method === 'POST') return 'init';
    return (request.headers['content-range'] ?? '').startsWith('bytes */') ? 'query' : 'chunk';
  }

  private answer(
    route: FakeRoute,
    request: IncomingMessage,
    url: URL,
    body: Buffer,
    response: ServerResponse,
  ): void {
    const bearer = (request.headers.authorization ?? '').replace('Bearer ', '');
    if (route === 'token') {
      this.token(new URLSearchParams(body.toString('utf8')), response);
      return;
    }
    if (route === 'revoke') {
      const token = new URLSearchParams(body.toString('utf8')).get('token') ?? '';
      this.revoked.push(token);
      const known = this.refreshTokens.delete(token) || this.accessTokens.has(token);
      this.send(response, known ? 200 : 400, known ? {} : { error: 'invalid_token' });
      return;
    }
    if (route === 'tokeninfo') {
      // The token travels in the form body, as Google documents; a copy in the address or a
      // header would be a leak, so the fake records where it arrived.
      const token = new URLSearchParams(body.toString('utf8')).get('access_token') ?? '';
      const known = this.accessTokens.get(token);
      this.tokenInfoBodies.push(body.toString('utf8'));
      this.tokenInfoUrls.push(url.search);
      this.send(
        response,
        known === undefined ? 400 : 200,
        known === undefined
          ? { error: 'invalid_token' }
          : {
              scope: known.tokenInfoScopes ?? known.scopes ?? FAKE_UPLOAD_SCOPES,
              expires_in: '3000',
            },
      );
      return;
    }
    const grant = this.accessTokens.get(bearer);
    if (grant === undefined) {
      this.send(response, 401, { error: { errors: [{ reason: 'authError' }] } });
      return;
    }
    if (route === 'channels') {
      this.send(response, 200, {
        items:
          grant.channelId === null
            ? []
            : [
                {
                  id: grant.channelId,
                  snippet: { title: grant.channelTitle ?? 'My channel' },
                  contentDetails: { relatedPlaylists: { uploads: `UU${grant.channelId}` } },
                },
              ],
      });
      return;
    }
    if (route === 'playlistitems') {
      this.playlistItems(url, response);
      return;
    }
    if (route === 'livebroadcasts') {
      this.liveBroadcasts(url, grant.channelId ?? '', response);
      return;
    }
    if (route === 'videos') {
      const ids = (url.searchParams.get('id') ?? '').split(',');
      this.send(response, 200, {
        items: ids.flatMap((id) => {
          const video = this.videos.get(id);
          return video === undefined
            ? []
            : [
                {
                  id,
                  status: {
                    uploadStatus: video.uploadStatus,
                    privacyStatus: video.privacyStatus,
                  },
                  processingDetails: { processingStatus: video.processingStatus ?? 'processing' },
                  ...(video.duration === undefined
                    ? {}
                    : { contentDetails: { duration: video.duration } }),
                  ...(video.channelId === undefined
                    ? {}
                    : { snippet: { channelId: video.channelId, title: video.title } }),
                },
              ];
        }),
      });
      return;
    }
    if (route === 'init') {
      this.init(request, url, body, response);
      return;
    }
    const session = this.sessionOf(url);
    if (session === undefined || session.gone) {
      this.send(response, 404, {});
      return;
    }
    if (route === 'chunk') this.store(url, request, body);
    this.progress(session, response);
  }

  /** playlistItems.list over `uploads`. */
  private playlistItems(url: URL, response: ServerResponse): void {
    const channelId = (url.searchParams.get('playlistId') ?? '').replace(/^UU/u, '');
    this.page(
      url,
      this.uploads.get(channelId) ?? [],
      (id) => ({
        snippet: {
          title: this.videos.get(id)?.title ?? 'Deleted video',
          resourceId: { kind: 'youtube#video', videoId: id },
        },
      }),
      response,
    );
  }

  /** liveBroadcasts.list: like Google, exactly one of `broadcastStatus`, `id` and `mine`. */
  private liveBroadcasts(url: URL, channelId: string, response: ServerResponse): void {
    const filters = ['broadcastStatus', 'id', 'mine'].filter((name) => url.searchParams.has(name));
    if (filters.length !== 1) {
      this.send(response, 400, { error: { errors: [{ reason: 'incompatibleParameters' }] } });
      return;
    }
    this.page(url, this.broadcasts.get(channelId) ?? [], (id) => ({ id }), response);
  }

  /** `pageToken` is `p<offset>`, `maxResults` is honoured. */
  private page(
    url: URL,
    ids: readonly string[],
    item: (id: string) => unknown,
    response: ServerResponse,
  ): void {
    const offset = Number((url.searchParams.get('pageToken') ?? 'p0').slice(1));
    const size = Number(url.searchParams.get('maxResults') ?? '5');
    this.send(response, 200, {
      items: ids.slice(offset, offset + size).map((id) => item(id)),
      ...(offset + size < ids.length ? { nextPageToken: `p${String(offset + size)}` } : {}),
    });
  }

  private token(form: URLSearchParams, response: ServerResponse): void {
    if (form.get('client_secret') !== this.clientSecret) {
      this.send(response, 401, { error: 'invalid_client' });
      return;
    }
    let grant: (FakeGrant & { challenge?: string }) | undefined;
    let refreshToken: string | null = null;
    if (form.get('grant_type') === 'authorization_code') {
      grant = this.codes.get(form.get('code') ?? '');
      this.codes.delete(form.get('code') ?? '');
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (grant?.challenge !== undefined && grant.challenge !== challenge) grant = undefined;
      if (grant !== undefined) {
        refreshToken =
          grant.refreshToken === undefined
            ? `refresh-${String(++this.counter)}`
            : grant.refreshToken;
        if (refreshToken !== null) this.refreshTokens.set(refreshToken, grant);
      }
    } else {
      const previous = form.get('refresh_token') ?? '';
      grant = this.refreshTokens.get(previous);
      if (grant !== undefined && this.rotateRefreshTo !== null) {
        refreshToken = this.rotateRefreshTo;
        this.refreshTokens.delete(previous);
        this.refreshTokens.set(refreshToken, grant);
        this.rotateRefreshTo = null;
      }
    }
    if (grant === undefined) {
      this.send(response, 400, { error: 'invalid_grant' });
      return;
    }
    const accessToken = `access-${String(++this.counter)}`;
    this.accessTokens.set(accessToken, grant);
    this.send(response, 200, {
      access_token: accessToken,
      expires_in: 3600,
      scope: grant.scopes ?? FAKE_UPLOAD_SCOPES,
      ...(refreshToken === null ? {} : { refresh_token: refreshToken }),
    });
  }

  private init(request: IncomingMessage, url: URL, body: Buffer, response: ServerResponse): void {
    const id = `session-${String(++this.counter)}`;
    this.sessions.push({
      id,
      total: Number(request.headers['x-upload-content-length']),
      received: [],
      length: 0,
      metadata: JSON.parse(body.toString('utf8')) as Record<string, unknown>,
      query: url.searchParams,
      videoId: null,
      gone: false,
    });
    response.writeHead(200, {
      location: this.locationOverride ?? `${this.origin}/upload/youtube/v3/videos?upload_id=${id}`,
    });
    response.end();
  }

  private sessionOf(url: URL): FakeSession | undefined {
    return this.sessions.find((session) => session.id === url.searchParams.get('upload_id'));
  }

  private store(url: URL, request: IncomingMessage, body: Buffer): void {
    const session = this.sessionOf(url);
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(request.headers['content-range'] ?? '');
    if (session === undefined || range === null) return;
    if (Number(range[1]) !== session.length) return;
    session.received.push(body);
    session.length += body.length;
    if (session.length === session.total && session.videoId === null) {
      session.videoId = `video-${String(this.sessions.indexOf(session) + 1)}`;
      const status = session.metadata['status'] as { privacyStatus: string };
      this.videos.set(session.videoId, {
        uploadStatus: 'uploaded',
        privacyStatus: status.privacyStatus,
      });
    }
  }

  private progress(session: FakeSession, response: ServerResponse): void {
    if (session.videoId !== null) {
      const video = this.videos.get(session.videoId);
      this.send(response, 201, {
        id: session.videoId,
        status: { uploadStatus: video?.uploadStatus, privacyStatus: video?.privacyStatus },
      });
      return;
    }
    response.writeHead(
      308,
      session.length === 0 ? {} : { range: `bytes=0-${String(session.length - 1)}` },
    );
    response.end();
  }

  private send(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  }
}
