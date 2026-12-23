import type { HealthCheckStatus } from '@claw/shared-types';

export type HealthStatus = {
  status: HealthCheckStatus;
  timestamp: string;
  service: string;
  database: 'up' | 'down';
  /** Down means every batch is refused with 503, so the service is degraded, not dead. */
  redis: 'up' | 'down';
};
