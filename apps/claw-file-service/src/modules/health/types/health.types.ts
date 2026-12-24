import { type HealthCheckStatus, type ServiceStatus } from '../../../common/enums';

/**
 * file-service `/health`. health-service's fan-out reads `services.clamav`
 * and `services.convertWorker` to drive their status components, so the keys are a
 * contract (see health-service's DEPENDENCY_PROBES). No host, port or error text.
 */
export interface HealthStatus {
  status: HealthCheckStatus;
  timestamp: string;
  services: {
    database: ServiceStatus;
    redis: ServiceStatus;
    /** clamd `zPING` → `PONG`. DOWN degrades, never fails, this service. */
    clamav: ServiceStatus;
    /**
     * The convert worker, which only this service can reach. DISABLED while an admin has conversions
     * off (`convert.enabled`). DOWN degrades, never fails, this service.
     */
    convertWorker: ServiceStatus;
  };
}
