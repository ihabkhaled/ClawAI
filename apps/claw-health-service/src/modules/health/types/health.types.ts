import { type ServiceStatus } from '@claw/shared-types';
import { type AlertEnv } from '../../../app/config/app-config.types';
import { type AggregatedHealthStatus } from '../enums/aggregated-health-status.enum';

export interface ServiceHealthResult {
  name: string;
  status: ServiceStatus;
  responseTimeMs: number | null;
  error: string | null;
}

export interface AggregatedHealthSummary {
  total: number;
  up: number;
  down: number;
}

export interface AggregatedHealth {
  status: AggregatedHealthStatus;
  timestamp: string;
  services: ServiceHealthResult[];
  summary: AggregatedHealthSummary;
  /**
   * Dependencies their source reported `disabled` (DEPENDENCY_PROBES) and OPTIONAL_SERVICES this host leaves out. Not in
   * `services`: disabled is neither up nor down, and must never read as an outage.
   */
  disabledDependencies: string[];
}

/**
 * A dependency read from another service's `/health` body:
 * `body.services[key]` of `source`, published under `name`.
 */
export interface DependencyProbe {
  name: string;
  source: string;
  key: string;
}

/** A service this host may leave out, and the environment variable that turns it on. */
export interface OptionalService {
  name: string;
  variable: keyof Pick<AlertEnv, 'CLAW_INCIDENT_SERVICE'>;
}

/** What one service's health check produced: its row, and the body it answered with. */
export interface ServiceCheckOutcome {
  result: ServiceHealthResult;
  body: unknown;
}

/** One service row as an anonymous caller sees it: up or down, nothing else. */
export interface PublicServiceHealth {
  name: string;
  status: ServiceStatus;
  responseTimeMs: null;
  error: null;
}

/**
 * The public `/health` body. Same shape as {@link AggregatedHealth} so existing
 * consumers keep parsing it, but no error strings, no timings and no
 * dependency list: those carry internal hostnames and DNS errors.
 */
export interface PublicAggregatedHealth {
  status: AggregatedHealthStatus;
  timestamp: string;
  services: PublicServiceHealth[];
  summary: AggregatedHealthSummary;
}
