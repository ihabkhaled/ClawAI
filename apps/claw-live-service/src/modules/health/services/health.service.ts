import { Inject, Injectable, Optional } from '@nestjs/common';
import { HealthCheckStatus } from '@claw/shared-types';
import { LIVE_SERVICE } from '@claw/shared-constants';

import { type HealthStatus } from '../types/health.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_ENGINE_HEALTH_PORT } from '../../highlights/contracts/constants/highlight-tokens.constants';
import type { HighlightEngineHealthPort } from '../../highlights/contracts/ports/highlight-engine-health.port';
import type { HighlightScannerHealthReport } from '../../highlights/upload-check/types/highlight-upload-check.types';
import type { ProcessHealthReport } from '../types/process-health.types';
import { ProcessHealthService } from './process-health.service';
import { ScannerHealthService } from './scanner-health.service';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    /** The Highlight engine's state. Absent until the engine package lands: `highlights` is then left out. */
    @Optional()
    @Inject(HIGHLIGHT_ENGINE_HEALTH_PORT)
    private readonly highlightEngine?: HighlightEngineHealthPort,
    @Optional()
    private readonly scanner?: ScannerHealthService,
    @Optional()
    private readonly processes?: ProcessHealthService,
  ) {}

  async check(): Promise<HealthStatus> {
    let status = HealthCheckStatus.OK;
    let database: HealthStatus['database'] = 'up';
    try {
      await this.prisma.query(
        this.prisma.raw.sql`SELECT 1 AS ok`.returnsRow({ ok: 'pg/int4@1' }).build(),
      );
    } catch {
      status = HealthCheckStatus.DOWN;
      database = 'down';
    }
    // A degraded Highlight engine (a stage has no handler) is reported here but never turns the
    // overall status DOWN: Live Intelligence and the Docker health check must keep working.
    const highlights = this.highlightEngine?.health().state;
    // The upload scanner is a status component of its own: it never turns Live DOWN, and a row that cannot be
    // read is "not measured". A database that just failed its check is not asked again.
    const scanner =
      database === 'up'
        ? await this.scanner?.report().catch((): HighlightScannerHealthReport => ({}))
        : undefined;
    const running = await this.processes
      ?.report(database === 'up')
      .catch((): ProcessHealthReport => ({}));
    const services = { ...scanner?.services, ...running };
    return {
      status,
      timestamp: new Date().toISOString(),
      service: LIVE_SERVICE,
      database,
      ...(highlights === undefined ? {} : { highlights }),
      ...scanner,
      ...(Object.keys(services).length === 0 ? {} : { services }),
    };
  }
}
