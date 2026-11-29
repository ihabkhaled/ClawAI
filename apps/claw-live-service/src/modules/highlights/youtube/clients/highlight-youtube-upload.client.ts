import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from '../constants/highlight-youtube.constants';
import {
  HIGHLIGHT_UPLOAD_MIME_TYPE,
  HIGHLIGHT_UPLOAD_PARTS,
  HIGHLIGHT_UPLOAD_PATH,
} from '../constants/highlight-youtube-http.constants';
import { HighlightGoogleMethod } from '../enums/highlight-google-method.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import type {
  HighlightChunkPut,
  HighlightChunkReply,
  HighlightGoogleEndpoints,
  HighlightGoogleResponse,
  HighlightSessionQuery,
  HighlightSessionStart,
  HighlightYoutubeResult,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';
import {
  highlightFailed,
  highlightOk,
  highlightRefusal,
  isHighlightSuccessStatus,
} from '../utilities/highlight-google-result.utility';
import { isHighlightSessionUrl } from '../utilities/highlight-youtube-oauth.utility';
import {
  highlightInsertBody,
  toHighlightChunkReply,
} from '../utilities/highlight-youtube-upload.utility';
import { HighlightGoogleHttpClient } from './highlight-google-http.client';

/**
 * The resumable upload protocol of videos.insert (scope youtube.upload). The session address is a
 * credential: it is followed only on the upload origin and never logged.
 */
@Injectable()
export class HighlightYoutubeUploadClient {
  private readonly logger = new Logger(HighlightYoutubeUploadClient.name);

  constructor(
    private readonly http: HighlightGoogleHttpClient,
    @Inject(HIGHLIGHT_YOUTUBE_ENDPOINTS) private readonly endpoints: HighlightGoogleEndpoints,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
  ) {}

  /** Opens a session: the videos.insert call that costs quota. The value is the session URL. */
  async startSession(start: HighlightSessionStart): Promise<HighlightYoutubeResult<string>> {
    const body = JSON.stringify(highlightInsertBody(start.metadata));
    const query = new URLSearchParams({
      uploadType: 'resumable',
      part: HIGHLIGHT_UPLOAD_PARTS,
      notifySubscribers: String(start.notifySubscribers),
    });
    const response = await this.http.send({
      url: `${this.endpoints.uploadOrigin}${HIGHLIGHT_UPLOAD_PATH}?${query.toString()}`,
      allowedBase: this.endpoints.uploadOrigin,
      method: HighlightGoogleMethod.POST,
      headers: {
        authorization: `Bearer ${start.accessToken}`,
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-length': String(start.totalBytes),
        'x-upload-content-type': HIGHLIGHT_UPLOAD_MIME_TYPE,
      },
      body,
      timeoutMs: this.timings.requestTimeoutMs,
      signal: start.signal,
    });
    return this.sessionOf(response);
  }

  putChunk(chunk: HighlightChunkPut): Promise<HighlightChunkReply> {
    const end = chunk.start + chunk.bytes.byteLength - 1;
    return this.put(
      chunk,
      {
        'content-type': HIGHLIGHT_UPLOAD_MIME_TYPE,
        'content-range': `bytes ${String(chunk.start)}-${String(end)}/${String(chunk.totalBytes)}`,
      },
      chunk.bytes,
    );
  }

  /** Asks how much YouTube holds; a finished upload answers with the video. Sends no bytes. */
  querySession(query: HighlightSessionQuery): Promise<HighlightChunkReply> {
    return this.put(query, { 'content-range': `bytes */${String(query.totalBytes)}` });
  }

  private async put(
    session: HighlightSessionQuery,
    headers: Record<string, string>,
    body?: Uint8Array<ArrayBuffer>,
  ): Promise<HighlightChunkReply> {
    const response = await this.http.send({
      url: session.sessionUrl,
      allowedBase: this.endpoints.uploadOrigin,
      method: HighlightGoogleMethod.PUT,
      headers: { authorization: `Bearer ${session.accessToken}`, ...headers },
      ...(body === undefined ? {} : { body }),
      timeoutMs: this.timings.chunkTimeoutMs,
      signal: session.signal,
    });
    return toHighlightChunkReply(response);
  }

  private sessionOf(response: HighlightGoogleResponse | null): HighlightYoutubeResult<string> {
    if (response === null || !isHighlightSuccessStatus(response.status)) {
      const refusal = highlightRefusal(response);
      this.logger.warn(
        `upload session refused status=${String(response?.status ?? 0)} reason=${refusal.reason ?? 'none'}`,
      );
      return refusal;
    }
    const location = response.headers.get('location');
    if (location === null || !isHighlightSessionUrl(location, this.endpoints.uploadOrigin)) {
      this.logger.error('upload session answer named no usable address');
      return highlightFailed(HighlightYoutubeFailure.UNRECOGNIZED);
    }
    return highlightOk(location);
  }
}
