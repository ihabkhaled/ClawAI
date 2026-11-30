import { Injectable, Logger } from '@nestjs/common';

import { RuntimeRunStoppedException } from '../../../common/errors';
import { RUNTIME_V2_STOP_KEY_PREFIX } from '../constants/runtime-v2-stop.constants';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { isUserStopSignal } from '../utilities/user-stop.utility';
import { StreamCancellationService } from './stream-cancellation.service';

/**
 * Stop for a Runtime V2 run, on the web chat's cross-replica Stop registry.
 *
 * Each paid model call holds the run's Stop key while it is in flight. A Stop
 * is written to the run journal first and broadcast second, so a call is
 * covered both ways: one already registered gets the broadcast, and one that
 * registers afterwards reads the ended run and never starts.
 */
@Injectable()
export class RuntimeV2RunStopService {
  private readonly logger = new Logger(RuntimeV2RunStopService.name);

  constructor(
    private readonly cancellation: StreamCancellationService,
    private readonly store: RuntimeV2Store,
  ) {}

  /** Aborts the run's call in flight on whichever replica holds it. Call after the journal says cancelled. */
  async stop(runId: string): Promise<void> {
    await this.cancellation.cancel(this.key(runId));
  }

  /**
   * Runs one paid call under the run's Stop key. Throws
   * `RuntimeRunStoppedException` when the run has ended or the owner stopped it.
   */
  async guard<T>(
    binding: RuntimeV2BoundInput,
    call: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const key = this.key(binding.runId);
    // Registered BEFORE the journal is read: no Stop can fall between the two.
    const controller = this.cancellation.register(key);
    try {
      if ((await this.store.hasRunEnded(binding)) || isUserStopSignal(controller.signal)) {
        this.logger.log(`guard: run ${binding.runId} is over, no model call made`);
        throw new RuntimeRunStoppedException();
      }
      return await call(controller.signal);
    } catch (error: unknown) {
      if (error instanceof RuntimeRunStoppedException || !isUserStopSignal(controller.signal)) {
        throw error;
      }
      throw new RuntimeRunStoppedException();
    } finally {
      this.cancellation.release(key);
    }
  }

  private key(runId: string): string {
    return `${RUNTIME_V2_STOP_KEY_PREFIX}${runId}`;
  }
}
