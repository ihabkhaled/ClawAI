import { setTimeout as pause } from 'node:timers/promises';

import { Inject, Injectable } from '@nestjs/common';

import { HighlightYoutubeUploadClient } from '../clients/highlight-youtube-upload.client';
import { HIGHLIGHT_YOUTUBE_TIMINGS } from '../constants/highlight-youtube.constants';
import {
  HIGHLIGHT_INCONCLUSIVE_FAILURES,
  HIGHLIGHT_TRANSIENT_FAILURES,
  HIGHLIGHT_UPLOAD_MAX_STALLS,
  HIGHLIGHT_UPLOAD_MAX_TRIES,
  HIGHLIGHT_UPLOAD_SPARE_STEPS,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightChunkReplyKind } from '../enums/highlight-chunk-reply-kind.enum';
import { HighlightSessionResultKind } from '../enums/highlight-session-result-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import type {
  HighlightChunkReply,
  HighlightFailedChunkReply,
  HighlightIncompleteChunkReply,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';
import type {
  HighlightSessionCursor,
  HighlightSessionResult,
  HighlightUploadSessionInput,
} from '../types/highlight-upload.types';
import { highlightRetryDelayMs } from '../utilities/highlight-upload-schedule.utility';
import {
  highlightSessionCursor,
  highlightSessionEnd,
  highlightTokenFailureResult,
} from '../utilities/highlight-upload-session.utility';

/**
 * Drives one resumable session. The rule it keeps: the total is stored BEFORE the last chunk is
 * sent, and from then on only YouTube may say what happened. An answer that cannot say it ends as
 * OUTCOME_UNKNOWN; nothing here ever opens a second session. A step returns a result to stop, or
 * null to go on.
 */
@Injectable()
export class HighlightUploadSessionManager {
  constructor(
    private readonly client: HighlightYoutubeUploadClient,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
  ) {}

  async run(input: HighlightUploadSessionInput): Promise<HighlightSessionResult> {
    const cursor = highlightSessionCursor(input);
    const limit =
      Math.ceil(input.totalBytes / this.timings.chunkBytes) * 2 + HIGHLIGHT_UPLOAD_SPARE_STEPS;
    for (let step = 0; step < limit; step += 1) {
      if (input.signal.aborted || !(await input.keepGoing())) {
        return highlightSessionEnd(HighlightSessionResultKind.STOPPED);
      }
      const token = await input.accessToken(false);
      if (token.kind === HighlightYoutubeResultKind.FAILED) {
        return highlightTokenFailureResult(token.failure, cursor.finalDispatched);
      }
      const result = cursor.asking
        ? await this.ask(input, cursor, token.value)
        : await this.send(input, cursor, token.value);
      if (result !== null) return result;
    }
    return highlightSessionEnd(HighlightSessionResultKind.INTERRUPTED);
  }

  private async ask(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    accessToken: string,
  ): Promise<HighlightSessionResult | null> {
    const reply = await this.client.querySession({
      accessToken,
      sessionUrl: input.sessionUrl,
      totalBytes: input.totalBytes,
      signal: input.signal,
    });
    return this.apply(input, cursor, reply, false);
  }

  private async send(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    accessToken: string,
  ): Promise<HighlightSessionResult | null> {
    if (!(await input.maySend())) return highlightSessionEnd(HighlightSessionResultKind.REFUSED);
    const end = Math.min(cursor.offset + this.timings.chunkBytes, input.totalBytes) - 1;
    const bytes = await input.readChunk(cursor.offset, end);
    if (bytes === null) return highlightSessionEnd(HighlightSessionResultKind.ASSET_MISSING);
    const last = end === input.totalBytes - 1;
    if (!(await this.save(input, cursor, last ? input.totalBytes : cursor.offset))) {
      return highlightSessionEnd(HighlightSessionResultKind.LEASE_LOST);
    }
    cursor.finalDispatched = last;
    const reply = await this.client.putChunk({
      accessToken,
      sessionUrl: input.sessionUrl,
      totalBytes: input.totalBytes,
      signal: input.signal,
      start: cursor.offset,
      bytes,
    });
    return this.apply(input, cursor, reply, true);
  }

  private apply(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    reply: HighlightChunkReply,
    sent: boolean,
  ): Promise<HighlightSessionResult | null> {
    switch (reply.kind) {
      case HighlightChunkReplyKind.COMPLETED: {
        return Promise.resolve({
          kind: HighlightSessionResultKind.COMPLETED,
          video: reply.video,
        });
      }
      case HighlightChunkReplyKind.GONE: {
        return Promise.resolve(
          highlightSessionEnd(
            cursor.finalDispatched
              ? HighlightSessionResultKind.OUTCOME_UNKNOWN
              : HighlightSessionResultKind.EXPIRED,
          ),
        );
      }
      case HighlightChunkReplyKind.UNREADABLE: {
        return this.unreadable(input, cursor);
      }
      case HighlightChunkReplyKind.INCOMPLETE: {
        return this.incomplete(input, cursor, reply, sent);
      }
      case HighlightChunkReplyKind.FAILED: {
        return this.failed(input, cursor, reply, sent);
      }
    }
  }

  /** A success without a video id: the video may exist. Ask again; never send anything. */
  private async unreadable(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
  ): Promise<HighlightSessionResult | null> {
    cursor.finalDispatched = true;
    if (!(await this.save(input, cursor, input.totalBytes))) {
      return highlightSessionEnd(HighlightSessionResultKind.LEASE_LOST);
    }
    cursor.failures += 1;
    if (cursor.failures >= HIGHLIGHT_UPLOAD_MAX_STALLS) {
      return highlightSessionEnd(HighlightSessionResultKind.OUTCOME_UNKNOWN);
    }
    cursor.asking = true;
    return this.wait(input, cursor.failures, null);
  }

  /** 308: YouTube says how much it holds, so no video exists yet and sending goes on from there. */
  private async incomplete(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    reply: HighlightIncompleteChunkReply,
    sent: boolean,
  ): Promise<HighlightSessionResult | null> {
    if (reply.nextOffset >= input.totalBytes) return this.later(input, cursor, reply.retryAfterMs);
    // No video exists, so this session may be left unfinished for a new one.
    if (input.mustRestart()) return highlightSessionEnd(HighlightSessionResultKind.EXPIRED);
    if (reply.nextOffset > cursor.offset) {
      cursor.failures = 0;
      cursor.stalls = 0;
    } else if (sent) {
      cursor.stalls += 1;
      if (cursor.stalls >= HIGHLIGHT_UPLOAD_MAX_STALLS) {
        return highlightSessionEnd(HighlightSessionResultKind.INTERRUPTED);
      }
    }
    cursor.offset = reply.nextOffset;
    cursor.asking = false;
    cursor.finalDispatched = false;
    if (!(await this.save(input, cursor, cursor.offset))) {
      return highlightSessionEnd(HighlightSessionResultKind.LEASE_LOST);
    }
    return reply.retryAfterMs === null ? null : this.wait(input, 1, reply.retryAfterMs);
  }

  private async failed(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    reply: HighlightFailedChunkReply,
    sent: boolean,
  ): Promise<HighlightSessionResult | null> {
    const { failure } = reply;
    if (failure === HighlightYoutubeFailure.AUTH) return this.reauthorize(input, cursor);
    if (HIGHLIGHT_TRANSIENT_FAILURES.has(failure)) {
      return this.later(input, cursor, reply.retryAfterMs);
    }
    if (cursor.finalDispatched) {
      const silent = HIGHLIGHT_INCONCLUSIVE_FAILURES.has(failure);
      // A status question's refusal, or an unknown refusal of the last chunk, proves nothing.
      if (silent && (!sent || failure === HighlightYoutubeFailure.UNRECOGNIZED)) {
        return highlightSessionEnd(HighlightSessionResultKind.OUTCOME_UNKNOWN);
      }
    }
    return { kind: HighlightSessionResultKind.FAILED, failure };
  }

  /** One forced refresh per run, then YouTube is asked where the upload stands. */
  private async reauthorize(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
  ): Promise<HighlightSessionResult | null> {
    if (cursor.refreshed) {
      return { kind: HighlightSessionResultKind.FAILED, failure: HighlightYoutubeFailure.AUTH };
    }
    cursor.refreshed = true;
    cursor.asking = true;
    const token = await input.accessToken(true);
    return token.kind === HighlightYoutubeResultKind.FAILED
      ? highlightTokenFailureResult(token.failure, cursor.finalDispatched)
      : null;
  }

  /** A passing failure: wait, then ask where the upload stands. Bounded. */
  private async later(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    retryAfterMs: number | null,
  ): Promise<HighlightSessionResult | null> {
    cursor.failures += 1;
    if (cursor.failures > HIGHLIGHT_UPLOAD_MAX_TRIES) {
      return highlightSessionEnd(HighlightSessionResultKind.INTERRUPTED);
    }
    cursor.asking = true;
    // Storing again renews the lease before the wait.
    return (await this.save(input, cursor, cursor.saved))
      ? this.wait(input, cursor.failures, retryAfterMs)
      : highlightSessionEnd(HighlightSessionResultKind.LEASE_LOST);
  }

  private async wait(
    input: HighlightUploadSessionInput,
    failures: number,
    retryAfterMs: number | null,
  ): Promise<HighlightSessionResult | null> {
    try {
      await pause(highlightRetryDelayMs(failures, retryAfterMs, this.timings), undefined, {
        signal: input.signal,
      });
      return null;
    } catch {
      return highlightSessionEnd(HighlightSessionResultKind.STOPPED);
    }
  }

  private async save(
    input: HighlightUploadSessionInput,
    cursor: HighlightSessionCursor,
    bytesSent: number,
  ): Promise<boolean> {
    const saved = await input.saveProgress(bytesSent);
    if (saved) cursor.saved = bytesSent;
    return saved;
  }
}
