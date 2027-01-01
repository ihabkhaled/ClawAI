import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import { HealthCheckStatus, ServiceStatus } from '../../../common/enums';
import { ConvertWorkerHealthClient } from '../clients/convert-worker-health.client';
import { HealthStatus } from '../types/health.types';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly clamav: ClamavClient,
    private readonly convertWorker: ConvertWorkerHealthClient,
  ) {}

  async check(): Promise<HealthStatus> {
    const [dbOk, redisOk, clamavOk, convertWorkerOk] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      this.clamav.ping(),
      this.convertWorker.ping(),
    ]);

    const allUp = dbOk && redisOk;
    const allDown = !dbOk && !redisOk;
    // clamd down refuses uploads, a worker down refuses conversions, and nothing else stops:
    // DEGRADED, never DOWN, and the HTTP answer stays 200 so the container healthcheck does not
    // restart file-service over a dependency a restart cannot fix.
    const helperDown = clamavOk === false || convertWorkerOk === false;

    let status: HealthCheckStatus;
    if (allUp && !helperDown) {
      status = HealthCheckStatus.OK;
    } else if (allDown) {
      status = HealthCheckStatus.DOWN;
    } else {
      status = HealthCheckStatus.DEGRADED;
    }

    return {
      status,
      timestamp: new Date().toISOString(),
      services: {
        database: dbOk ? ServiceStatus.UP : ServiceStatus.DOWN,
        redis: redisOk ? ServiceStatus.UP : ServiceStatus.DOWN,
        clamav: this.helperStatus(clamavOk),
        convertWorker: this.helperStatus(convertWorkerOk),
      },
    };
  }

  private helperStatus(ok: boolean | null): ServiceStatus {
    if (ok === null) {
      return ServiceStatus.DISABLED;
    }
    return ok ? ServiceStatus.UP : ServiceStatus.DOWN;
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await this.prisma.query(
        this.prisma.raw.sql`SELECT 1 AS "one"`.returnsRow({ one: 'pg/int4@1' }).build(),
      );
      return true;
    } catch {
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    try {
      const pong = await this.redis.getClient().ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }
}
