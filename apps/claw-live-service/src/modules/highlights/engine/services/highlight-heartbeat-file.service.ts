import { writeFile } from 'node:fs/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_HEARTBEAT_FILE_PATH,
} from '../constants/highlight-engine-runtime.constants';
import type { HighlightEngineTimings } from '../types/highlight-engine.types';

/**
 * The file the highlight-worker healthcheck reads (healthy while under 60 s old). Written every
 * heartbeat on its own timer, whether or not a job runs: it proves the process and its event loop
 * are alive. A degraded engine writes it too (`GET /health` is where degradation shows).
 */
@Injectable()
export class HighlightHeartbeatFileService {
  private readonly logger = new Logger(HighlightHeartbeatFileService.name);
  private timer: NodeJS.Timeout | undefined;
  private failing = false;

  constructor(
    @Inject(HIGHLIGHT_HEARTBEAT_FILE_PATH) private readonly path: string,
    @Inject(HIGHLIGHT_ENGINE_TIMINGS) private readonly timings: HighlightEngineTimings,
  ) {}

  start(): void {
    if (this.timer !== undefined) return;
    void this.beat();
    this.timer = setInterval(() => void this.beat(), this.timings.heartbeatMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async beat(): Promise<void> {
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a constant path (specs inject a temp file)
      await writeFile(this.path, `${new Date().toISOString()}\n`);
      this.failing = false;
    } catch {
      // Once per outage: a missing volume would otherwise log every 10 s.
      if (!this.failing) this.logger.warn('the highlight worker heartbeat file cannot be written');
      this.failing = true;
    }
  }
}
