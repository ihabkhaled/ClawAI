import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import { HighlightAlignerProcessAdapter } from '../adapters/highlight-aligner-process.adapter';
import {
  HIGHLIGHT_WORD_TIMING_IDLE_MS,
  HIGHLIGHT_WORD_TIMING_MAX_FAILURES,
  HIGHLIGHT_WORD_TIMING_PIECE_TIMEOUT_MS,
  HIGHLIGHT_WORD_TIMING_REST_MS,
} from '../constants/highlight-word-timing.constants';
import { highlightAlignReplySchema } from '../schemas/highlight-word-timing.schema';
import type {
  HighlightAlignerChild,
  HighlightAlignReply,
  HighlightWordTime,
} from '../types/highlight-word-timing.types';

/**
 * Owns the one aligner process: one piece at a time (so the CPU it takes is bounded), a limit on
 * each piece, a rest after repeated failures and an exit when idle. It never throws: null means
 * "no word times", and the caller keeps today's estimate.
 */
@Injectable()
export class HighlightWordAlignerService implements OnModuleDestroy {
  private readonly logger = new Logger(HighlightWordAlignerService.name);
  private child: HighlightAlignerChild | null = null;
  private waiting: ((reply: HighlightAlignReply | null) => void) | null = null;
  private waitingFor = -1;
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 0;
  private failures = 0;
  private restUntil = 0;
  private idle: NodeJS.Timeout | null = null;
  private missingReported = false;

  constructor(private readonly processes: HighlightAlignerProcessAdapter) {}

  onModuleDestroy(): void {
    this.stop();
  }

  align(
    samples: Float32Array,
    tokens: string[],
    signal: AbortSignal,
  ): Promise<(HighlightWordTime | null)[] | null> {
    const turn = this.queue.then(() => this.run(samples, tokens, signal));
    // `run` never rejects.
    this.queue = turn;
    return turn;
  }

  private async run(
    samples: Float32Array,
    tokens: string[],
    signal: AbortSignal,
  ): Promise<(HighlightWordTime | null)[] | null> {
    if (signal.aborted || Date.now() < this.restUntil || !this.isInstalled()) return null;
    this.clearIdle();
    const reply = await this.ask(samples, tokens, signal);
    // A cancelled wait says nothing about the aligner.
    if (!signal.aborted) this.count(reply !== null && !reply.failed);
    this.idle = setTimeout(() => this.stop(), HIGHLIGHT_WORD_TIMING_IDLE_MS);
    this.idle.unref();
    return reply?.words ?? null;
  }

  /** Null when the process did not answer; it is then killed, so a late answer cannot arrive. */
  private async ask(
    samples: Float32Array,
    tokens: string[],
    signal: AbortSignal,
  ): Promise<HighlightAlignReply | null> {
    this.nextId += 1;
    const id = this.nextId;
    let timer: NodeJS.Timeout | undefined;
    let onAbort: () => void = () => {};
    try {
      const reply = await new Promise<HighlightAlignReply | null>((resolve) => {
        this.waiting = resolve;
        this.waitingFor = id;
        timer = setTimeout(() => resolve(null), HIGHLIGHT_WORD_TIMING_PIECE_TIMEOUT_MS);
        onAbort = (): void => resolve(null);
        signal.addEventListener('abort', onAbort, { once: true });
        if (!this.process().send({ id, samples, tokens })) resolve(null);
      });
      if (reply === null) this.stop();
      return reply;
    } catch {
      this.stop();
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      this.waiting = null;
    }
  }

  private process(): HighlightAlignerChild {
    if (this.child !== null) return this.child;
    const child = this.processes.spawn();
    child.onReply((message) => this.receive(message));
    child.onExit(() => {
      if (this.child !== child) return;
      this.child = null;
      this.waiting?.(null);
    });
    this.child = child;
    return child;
  }

  private receive(message: unknown): void {
    const parsed = highlightAlignReplySchema.safeParse(message);
    if (parsed.success && parsed.data.id === this.waitingFor) this.waiting?.(parsed.data);
  }

  private count(worked: boolean): void {
    this.failures = worked ? 0 : this.failures + 1;
    if (this.failures < HIGHLIGHT_WORD_TIMING_MAX_FAILURES) return;
    this.failures = 0;
    this.restUntil = Date.now() + HIGHLIGHT_WORD_TIMING_REST_MS;
    this.stop();
    this.logger.warn('word timing is resting after repeated failures; cuts use estimated times');
  }

  private isInstalled(): boolean {
    const installed = this.processes.isInstalled();
    if (!installed && !this.missingReported) {
      this.missingReported = true;
      this.logger.warn('word timing model is not in this image; cuts use estimated times');
    }
    return installed;
  }

  private stop(): void {
    this.clearIdle();
    const child = this.child;
    this.child = null;
    child?.kill();
  }

  private clearIdle(): void {
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = null;
  }
}
