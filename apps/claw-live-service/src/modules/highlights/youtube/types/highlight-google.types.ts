import type { HighlightChunkReplyKind } from '../enums/highlight-chunk-reply-kind.enum';
import type { HighlightGoogleMethod } from '../enums/highlight-google-method.enum';
import type { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import type { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';

export type HighlightGoogleEndpoints = {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  /** Google's public token check; the access token goes in the POST body. */
  tokenInfoUrl: string;
  apiOrigin: string;
  /** The only origin an upload session address may name. */
  uploadOrigin: string;
};

export type HighlightYoutubeTimings = {
  tickMs: number;
  requestTimeoutMs: number;
  chunkTimeoutMs: number;
  chunkBytes: number;
  retryBaseMs: number;
  retryMaxMs: number;
  refreshWaitMs: number;
};

export type HighlightGoogleRequest = {
  url: string;
  /** The configured address whose host this call may reach. */
  allowedBase: string;
  method: HighlightGoogleMethod;
  headers: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type HighlightGoogleResponse = {
  status: number;
  headers: Headers;
  /** Empty when the body was too large or could not be read. */
  text: string;
};

export type HighlightYoutubeFailed = {
  kind: HighlightYoutubeResultKind.FAILED;
  failure: HighlightYoutubeFailure;
  /** Google's reason string when it is a plain word; safe to log. */
  reason: string | null;
};

export type HighlightYoutubeResult<TValue> =
  { kind: HighlightYoutubeResultKind.OK; value: TValue } | HighlightYoutubeFailed;

export type HighlightGoogleTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
};

export type HighlightCodeExchange = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
};

export type HighlightTokenRefresh = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
};

export type HighlightAuthorizationRequest = {
  authorizeUrl: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  /** Adds the optional `youtube.download` permission to the request. Absent means off. */
  includeDownloadScope?: boolean;
};

export type HighlightChannel = {
  id: string;
  title: string;
};

export type HighlightRemoteVideo = {
  id: string;
  /** `public`, `unlisted` or `private`, as YouTube reports it. */
  privacyStatus: string | null;
  uploadStatus: string | null;
  processingStatus: string | null;
};

export type HighlightUploadMetadata = {
  title: string;
  description: string;
  tags: string[];
  language: string;
  privacyStatus: string;
  /** ISO-8601; only for a scheduled upload. */
  publishAt?: string;
  madeForKids: boolean;
  paidPromotion: boolean;
  syntheticMedia: boolean;
};

export type HighlightSessionStart = {
  accessToken: string;
  metadata: HighlightUploadMetadata;
  notifySubscribers: boolean;
  totalBytes: number;
  signal: AbortSignal;
};

export type HighlightSessionQuery = {
  accessToken: string;
  sessionUrl: string;
  totalBytes: number;
  signal: AbortSignal;
};

export type HighlightChunkPut = HighlightSessionQuery & {
  bytes: Uint8Array<ArrayBuffer>;
  start: number;
};

export type HighlightChunkReply =
  | { kind: HighlightChunkReplyKind.COMPLETED; video: HighlightRemoteVideo }
  | { kind: HighlightChunkReplyKind.INCOMPLETE; nextOffset: number; retryAfterMs: number | null }
  | { kind: HighlightChunkReplyKind.GONE }
  | { kind: HighlightChunkReplyKind.UNREADABLE }
  | {
      kind: HighlightChunkReplyKind.FAILED;
      failure: HighlightYoutubeFailure;
      reason: string | null;
      retryAfterMs: number | null;
    };

export type HighlightIncompleteChunkReply = Extract<
  HighlightChunkReply,
  { kind: HighlightChunkReplyKind.INCOMPLETE }
>;

export type HighlightFailedChunkReply = Extract<
  HighlightChunkReply,
  { kind: HighlightChunkReplyKind.FAILED }
>;

/** The uploads playlist of the token's own channel, when it has one. */
export type HighlightChannelUploads = {
  playlistId: string | undefined;
};
