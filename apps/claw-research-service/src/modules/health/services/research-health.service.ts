import { Injectable } from '@nestjs/common';

import {
  RESEARCH_WORKER_ALIVE_KEY,
  RESEARCH_WORKER_ALIVE_REDIS_TIMEOUT_MS,
} from '../../../common/constants/research-worker.constants';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { SidecarHealthState } from '../../fetch/enums/sidecar-health-state.enum';
import { SidecarHealthService } from '../../fetch/services/sidecar-health.service';
import { ResearchBrowserProbeClient } from '../clients/research-browser-probe.client';
import { DEEP_WORKER_HEALTH_KEY, RESEARCH_BROWSER_HEALTH_KEY } from '../constants/health.constants';
import { ResearchHealthStatus } from '../enums/research-health-status.enum';
import type { ResearchHealthResponse } from '../types/health.types';

/**
 * Builds research-service `/health`: the service answering at all is "ok";
 * an enabled sidecar that does not answer makes it "degraded", never down —
 * research keeps working on the other tiers. A disabled sidecar changes nothing.
 *
 * `services.researchBrowser` is the headless browser container, which only this service reaches.
 *
 * `services.deepWorker` is the job worker container, which has no port of its own: it refreshes a short-lived Redis key
 * on every good tick (`up` while the key is there, `down` when it has lapsed, left out when Redis does not answer, so a
 * Redis blink is never an outage). A worker that is down degrades research: Deep research jobs wait, nothing else does.
 */
@Injectable()
export class ResearchHealthService {
  constructor(
    private readonly sidecars: SidecarHealthService,
    private readonly redis: RedisService,
    private readonly browser: ResearchBrowserProbeClient,
  ) {}

  async check(): Promise<ResearchHealthResponse> {
    const [sidecars, worker, listening] = await Promise.all([
      this.sidecars.report(),
      this.deepWorker(),
      this.browser.isListening(),
    ]);
    const services = {
      ...sidecars,
      ...(worker === null ? {} : { [DEEP_WORKER_HEALTH_KEY]: worker }),
      [RESEARCH_BROWSER_HEALTH_KEY]: listening ? SidecarHealthState.UP : SidecarHealthState.DOWN,
    };
    const anyDown = Object.values(services).includes(SidecarHealthState.DOWN);
    return {
      status: anyDown ? ResearchHealthStatus.DEGRADED : ResearchHealthStatus.OK,
      service: 'research-service',
      services,
    };
  }

  private async deepWorker(): Promise<SidecarHealthState | null> {
    try {
      const beat = await this.redis.getBounded(
        RESEARCH_WORKER_ALIVE_KEY,
        RESEARCH_WORKER_ALIVE_REDIS_TIMEOUT_MS,
      );
      return beat === null ? SidecarHealthState.DOWN : SidecarHealthState.UP;
    } catch {
      return null;
    }
  }
}
