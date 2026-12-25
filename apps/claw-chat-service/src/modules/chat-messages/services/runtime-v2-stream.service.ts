import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { from, type Observable } from 'rxjs';

import { BusinessException } from '../../../common/errors';
import { RUNTIME_V2_ACTIVE_TTL_SECONDS } from '../constants/runtime-v2-run.constants';
import {
  RUNTIME_V2_POLL_FAILURE_TOLERANCE,
  RUNTIME_V2_POLL_MS,
} from '../constants/runtime-v2-stream.constants';
import {
  type RuntimeEventDto,
  type RuntimeStreamQueryDto,
  runtimeStreamQuerySchema,
} from '../dto/runtime-v2.dto';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import type { RuntimeV2RawStreamQuery } from '../types/runtime-v2-stream.types';
import { ChatStreamService } from './chat-stream.service';
import { ZeroRetentionPreviewService } from './zero-retention-preview.service';

@Injectable()
export class RuntimeV2StreamService {
  private readonly logger = new Logger(RuntimeV2StreamService.name);

  constructor(
    private readonly store: RuntimeV2Store,
    private readonly chatStream: ChatStreamService,
    private readonly previews: ZeroRetentionPreviewService,
  ) {}

  /**
   * `lastEventId` is the browser's own `Last-Event-ID` header, forwarded only
   * to the legacy chat path. Runtime v2 already resumes by its own numeric
   * cursor (`query.after`), so a wire event id from that protocol would mean
   * nothing to `streamEvents` and is deliberately not threaded through.
   */
  selectEvents(
    ownerId: string,
    threadId: string,
    query: RuntimeV2RawStreamQuery,
    expiresAtEpochSeconds?: number,
    lastEventId?: string,
  ): Observable<unknown> {
    if (query['protocol'] === 'v2') {
      const runtimeQuery = runtimeStreamQuerySchema.parse(query);
      return this.stream(ownerId, threadId, runtimeQuery, expiresAtEpochSeconds);
    }
    return this.chatStream.streamEvents(threadId, this.legacyReplay(query['replay']), lastEventId);
  }

  private stream(
    ownerId: string,
    threadId: string,
    query: RuntimeStreamQueryDto,
    expiresAtEpochSeconds?: number,
  ): Observable<RuntimeEventDto> {
    return from(this.read(ownerId, threadId, query, expiresAtEpochSeconds));
  }

  private legacyReplay(value: string | undefined): boolean {
    if (value === undefined || value === 'true') return true;
    if (value === 'false') return false;
    throw new BusinessException(
      'replay must be a boolean',
      'INVALID_STREAM_REPLAY',
      HttpStatus.BAD_REQUEST,
    );
  }

  private async *read(
    ownerId: string,
    threadId: string,
    query: RuntimeStreamQueryDto,
    expiresAtEpochSeconds?: number,
  ): AsyncGenerator<RuntimeEventDto> {
    const binding = await this.store.resolveBinding({
      ownerId,
      threadId,
      runId: query.runId,
      generation: query.generation,
      ttlSeconds: RUNTIME_V2_ACTIVE_TTL_SECONDS,
    });
    let cursor = query.after;
    let consecutiveFailures = 0;
    for (;;) {
      if (this.leaseExpired(expiresAtEpochSeconds)) return;
      let page;
      try {
        page = await this.store.readEvents({ ...binding, after: cursor });
      } catch (error) {
        // A poll is idempotent: it re-reads from the same cursor, so a failed
        // one can simply be repeated without losing or duplicating an event.
        // Letting it escape ended the whole stream, and the client renders that
        // as RUNTIME_STATE_UNAVAILABLE — a run that is still executing looks
        // dead. Seen while the agent ran `git commit`: one poll reported
        // `Connection is closed` while Redis answered PING and the service had
        // not restarted, and the run's work was lost. Only a sustained outage
        // should end the stream.
        consecutiveFailures += 1;
        if (consecutiveFailures > RUNTIME_V2_POLL_FAILURE_TOLERANCE) throw error;
        this.logger.warn(
          `Runtime V2 stream poll failed (${String(consecutiveFailures)}/${String(
            RUNTIME_V2_POLL_FAILURE_TOLERANCE,
          )}), retrying`,
        );
        await this.waitForNextPoll(expiresAtEpochSeconds);
        continue;
      }
      consecutiveFailures = 0;
      for (const event of page.events) {
        cursor = event.sequence;
        yield await this.withHeldPreview(event);
      }
      if (page.terminal) return;
      await this.waitForNextPoll(expiresAtEpochSeconds);
    }
  }

  /** A private run's question left the arguments out of the journal; they are added here, on the way to its owner. */
  private async withHeldPreview(event: RuntimeEventDto): Promise<RuntimeEventDto> {
    const { previewHeld, ...payload } = event.payload ?? {};
    if (previewHeld !== true) return event;
    const requestId = payload['requestId'];
    let argsPreview: string | null = null;
    try {
      if (typeof requestId === 'string') argsPreview = await this.previews.read(requestId);
    } catch {
      this.logger.warn(
        'A held approval preview could not be read; the question goes out without it',
      );
    }
    return { ...event, payload: { ...payload, argsPreview: argsPreview ?? '' } };
  }

  private leaseExpired(expiresAtEpochSeconds: number | undefined): boolean {
    return expiresAtEpochSeconds !== undefined && Date.now() >= expiresAtEpochSeconds * 1_000;
  }

  private waitForNextPoll(expiresAtEpochSeconds: number | undefined): Promise<void> {
    const untilExpiry =
      expiresAtEpochSeconds === undefined
        ? RUNTIME_V2_POLL_MS
        : Math.max(0, expiresAtEpochSeconds * 1_000 - Date.now());
    return new Promise((resolve) => setTimeout(resolve, Math.min(RUNTIME_V2_POLL_MS, untilExpiry)));
  }
}
