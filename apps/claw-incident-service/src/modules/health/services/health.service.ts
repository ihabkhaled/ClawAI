import { Injectable } from '@nestjs/common';
import { HealthCheckStatus } from '@claw/shared-types';
import { INCIDENT_SERVICE } from '@claw/shared-constants';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { type HealthStatus } from '../types/health.types';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<HealthStatus> {
    const [database, redis] = await Promise.all([
      this.probe(async () =>
        this.prisma.query(
          this.prisma.raw.sql`SELECT 1 AS ok`.returnsRow({ ok: 'pg/int4@1' }).build(),
        ),
      ),
      this.probe(async () => this.redis.ping()),
    ]);
    return {
      status: this.overall(database, redis),
      timestamp: new Date().toISOString(),
      service: INCIDENT_SERVICE,
      database,
      redis,
    };
  }

  private overall(
    database: HealthStatus['database'],
    redis: HealthStatus['redis'],
  ): HealthCheckStatus {
    if (database === 'down') return HealthCheckStatus.DOWN;
    return redis === 'down' ? HealthCheckStatus.DEGRADED : HealthCheckStatus.OK;
  }

  private async probe(call: () => Promise<unknown>): Promise<HealthStatus['database']> {
    try {
      await call();
      return 'up';
    } catch {
      return 'down';
    }
  }
}
