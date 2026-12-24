import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { TURN_SHUTDOWN_GRACE_MS } from '../constants/turn-shutdown.constants';
import type { LiveTurn } from '../types/turn-shutdown.types';

/**
 * What happens to the answers being written when this replica is told to stop (every release restarts
 * all of them). In this order, before the database, Redis and the broker close:
 *
 * 1. No new delivery is taken: the broker gives it to another replica.
 * 2. Turns still waiting for another run's lease are handed back at once.
 * 3. Running turns get `TURN_SHUTDOWN_GRACE_MS` to finish, and answer normally when they do.
 * 4. The rest are handed back: their lease is freed and nothing more is started or written for them.
 *    Their messages stay unacked, so when the channel closes the broker delivers each to another
 *    replica. There a turn that never started its generation is answered, and one that did gets the
 *    interrupted notice (ADR-286), which is also what a killed process leads to.
 *
 * It must run before the global modules (Redis, Prisma, RabbitMQ) are destroyed: Nest destroys feature
 * modules first, and a spec pins that order.
 */
@Injectable()
export class TurnShutdownManager implements OnModuleDestroy {
  private readonly logger = new Logger(TurnShutdownManager.name);
  private readonly live = new Set<LiveTurn>();
  private stopping = false;
  private onIdle: (() => void) | undefined;

  // Optional so hand-built specs keep their shape. Without it deliveries are not stopped here.
  constructor(@Optional() private readonly rabbit?: RabbitMQService) {}

  /** True once the shutdown began: a delivery that still arrives is handed back unread. */
  get isStopping(): boolean {
    return this.stopping;
  }

  enter(messageId: string, threadId: string): LiveTurn {
    const turn: LiveTurn = {
      messageId,
      threadId,
      waiting: false,
      generationStarted: false,
      abandoned: false,
      releaseRun: async () => {},
    };
    this.live.add(turn);
    return turn;
  }

  leave(turn: LiveTurn): void {
    this.live.delete(turn);
    if (this.onIdle !== undefined && this.activeCount() === 0) {
      this.onIdle();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    try {
      await this.rabbit?.stopConsuming();
    } catch (error: unknown) {
      this.logger.warn(`onModuleDestroy: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
    for (const turn of this.live) {
      if (turn.waiting) turn.abandoned = true;
    }
    await this.untilIdle(TURN_SHUTDOWN_GRACE_MS);
    await this.handBackRemaining();
  }

  /** Turns that are at work (not waiting on another run) and have not been handed back. */
  private activeCount(): number {
    let count = 0;
    for (const turn of this.live) {
      if (!turn.waiting && !turn.abandoned) count += 1;
    }
    return count;
  }

  private untilIdle(limitMs: number): Promise<void> {
    if (this.activeCount() === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.onIdle = undefined;
        resolve();
      };
      const timer = setTimeout(done, limitMs);
      this.onIdle = done;
    });
  }

  private async handBackRemaining(): Promise<void> {
    const rest = [...this.live];
    if (rest.length === 0) {
      return;
    }
    for (const turn of rest) {
      turn.abandoned = true;
    }
    this.logger.warn(
      `handBackRemaining: ${String(rest.length)} turn(s) handed back, ${String(
        rest.filter((turn) => turn.generationStarted).length,
      )} of them already generating`,
    );
    await Promise.allSettled(rest.map((turn) => turn.releaseRun()));
  }
}
