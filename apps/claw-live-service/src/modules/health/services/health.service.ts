import { Inject, Injectable, Optional } from '@nestjs/common';
import { HealthCheckStatus } from '@claw/shared-types';
import { LIVE_SERVICE } from '@claw/shared-constants';

import { type HealthStatus } from '../types/health.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_ENGINE_HEALTH_PORT } from '../../highlights/contracts/constants/highlight-tokens.constants';
import type { HighlightEngineHealthPort } from '../../highlights/contracts/ports/highlight-engine-health.port';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    /** The Highlight engine's state. Absent until the engine package lands: `highlights` is then left out. */
    @Optional()
    @Inject(HIGHLIGHT_ENGINE_HEALTH_PORT)
    private readonly highlightEngine?: HighlightEngineHealthPort,
  ) {}

  async check(): Promise<HealthStatus> {
    let status = HealthCheckStatus.OK;
    let database: HealthStatus['database'] = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      status = HealthCheckStatus.DOWN;
      database = 'down';
    }
    // A degraded Highlight engine (a stage has no handler) is reported here but never turns the
    // overall status DOWN: Live Intelligence and the Docker health check must keep working.
    const highlights = this.highlightEngine?.health().state;
    return {
      status,
      timestamp: new Date().toISOString(),
      service: LIVE_SERVICE,
      database,
      ...(highlights === undefined ? {} : { highlights }),
    };
  }
}
