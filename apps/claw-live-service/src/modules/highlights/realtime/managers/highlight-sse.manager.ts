import { HighlightErrorCode } from '@claw/shared-types';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';

import { HIGHLIGHT_JOB_VIEW_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { JobViewPort } from '../../contracts/ports/highlight-job-view.port';
import {
  HIGHLIGHT_SSE_MAX_STREAMS_PER_USER,
  HIGHLIGHT_SSE_TIMINGS,
} from '../constants/highlight-sse.constants';
import { HighlightStreamJobRepository } from '../repositories/highlight-stream-job.repository';
import { HighlightEventBusService } from '../services/highlight-event-bus.service';
import type { HighlightSseTimings, HighlightStreamViewer } from '../types/highlight-realtime.types';
import { HighlightSseConnection } from './highlight-sse-connection.manager';

/**
 * Opens `GET /highlights/jobs/:id/stream`. The job must be the caller's: a foreign or unknown id
 * is a 404 before one byte is written. A user holds a bounded number of streams. A viewer's own
 * job stays readable while the feature is off or their plan lost it (lead decision 2026-11-29),
 * so no policy gate applies here.
 */
@Injectable()
export class HighlightSseManager implements OnModuleDestroy {
  private readonly logger = new Logger(HighlightSseManager.name);
  private readonly open = new Map<string, Set<HighlightSseConnection>>();

  constructor(
    private readonly bus: HighlightEventBusService,
    private readonly jobs: HighlightStreamJobRepository,
    @Inject(HIGHLIGHT_SSE_TIMINGS) private readonly timings: HighlightSseTimings,
    @Optional() @Inject(HIGHLIGHT_JOB_VIEW_PORT) private readonly views?: JobViewPort,
  ) {}

  async stream(viewer: HighlightStreamViewer, response: Response): Promise<HighlightSseConnection> {
    const views = this.views;
    if (views === undefined) {
      throw new ServiceUnavailableException({
        message: 'Highlight Studio is not available',
        errorCode: HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED,
      });
    }
    if ((await this.jobs.findOwnedStatus(viewer)) === null) throw this.notFound();
    // Counted and added without an await in between, so parallel opens cannot pass the limit.
    const mine = this.open.get(viewer.userId) ?? new Set<HighlightSseConnection>();
    if (mine.size >= HIGHLIGHT_SSE_MAX_STREAMS_PER_USER) {
      throw new HttpException(
        { message: 'Too many open streams', errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const connection: HighlightSseConnection = new HighlightSseConnection(
      this.bus,
      this.jobs,
      views,
      response,
      viewer,
      this.timings,
      this.logger,
      () => this.forget(viewer.userId, connection),
    );
    mine.add(connection);
    this.open.set(viewer.userId, mine);
    // The response, not the request: it closes when the viewer goes away.
    response.on('close', () => {
      connection.close();
    });
    if (!(await this.start(connection, viewer.jobId))) {
      connection.close();
      throw this.notFound();
    }
    return connection;
  }

  /**
   * Once the headers are sent no HTTP error can follow, so a later failure only ends the stream
   * (the client reconnects).
   */
  private async start(connection: HighlightSseConnection, jobId: string): Promise<boolean> {
    try {
      return await connection.start();
    } catch (error: unknown) {
      connection.close();
      if (!connection.isStarted) throw error;
      const name = error instanceof Error ? error.name : typeof error;
      this.logger.warn(`stream ended while opening jobId=${jobId} error=${name}`);
      return true;
    }
  }

  openStreams(userId: string): number {
    return this.open.get(userId)?.size ?? 0;
  }

  onModuleDestroy(): void {
    for (const connections of this.open.values()) {
      for (const connection of connections) connection.close();
    }
  }

  private forget(userId: string, connection: HighlightSseConnection): void {
    const mine = this.open.get(userId);
    mine?.delete(connection);
    if (mine?.size === 0) this.open.delete(userId);
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      message: 'Highlight job not found',
      errorCode: HighlightErrorCode.HIGHLIGHT_NOT_FOUND,
    });
  }
}
