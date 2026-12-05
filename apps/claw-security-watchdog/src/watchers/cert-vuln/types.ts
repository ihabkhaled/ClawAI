import type { WatchdogDomain, WatchdogEvent } from '../../shared/event-bus.js';

/** The literal severity union `WatchdogEvent` uses, derived so it can never drift out of sync. */
export type WatchdogEventSeverity = WatchdogEvent['severity'];

/** One TLS certificate expiry check for a monitored domain. */
export interface CertExpiryCheck {
  domain: string;
  /** Null when the handshake/certificate fetch itself failed. */
  expiresAt: Date | null;
  checkedAt: Date;
  error?: string;
}

/**
 * Fetches a certificate's expiry for one domain. The production
 * implementation (`tls-cert-fetcher.ts`) opens a real TLS handshake; tests
 * inject a fake instead of hitting the network.
 */
export interface CertExpiryFetcher {
  fetchExpiry(domain: string): Promise<CertExpiryCheck>;
}

/** A single normalized dependency-vulnerability finding, scanner-agnostic. */
export interface VulnFinding {
  /** Stable identity used for new-vs-known diffing: `${advisoryId}:${packageName}`. */
  key: string;
  advisoryId: string;
  packageName: string;
  severity: 'critical' | 'high';
  summary: string;
  /** Which service/workspace the scan ran against, used for exploit correlation. */
  service: string;
}

/**
 * Runs a dependency/vulnerability scan and returns normalized findings.
 * Real implementations shell out to a scanner already used elsewhere in this
 * repo (`osv-scanner`, `npm audit`); this interface exists so the watcher's
 * diffing/correlation/alerting logic is testable without a real scanner.
 */
export interface VulnScanner {
  readonly name: string;
  scan(): Promise<VulnFinding[]>;
}

/**
 * Persists which vulnerability findings have already been seen, so a run
 * reports only what's new instead of re-alerting on the same known issue
 * every time it scans. Backed by the shared `watchdog_findings` Mongo
 * collection (`src/shared/mongo-client.ts`) in production — there is no
 * dedicated baseline collection; see `vuln-baseline-repository.ts`.
 */
export interface VulnBaselineRepository {
  loadKnownKeys(): Promise<ReadonlySet<string>>;
  /** Records findings that `loadKnownKeys` did not already contain. Callers must only pass findings that are actually new. */
  recordNewFindings(findings: readonly VulnFinding[]): Promise<void>;
}

/** The fields of a watchdog event this watcher needs to read back, independent of storage. */
export interface WatchdogEventSummary {
  domain: WatchdogDomain;
  severity: WatchdogEventSeverity;
  source: string;
  detectedAt: string;
  summary: string;
}

/**
 * Read-only access to recently emitted watchdog events, used for
 * exploit-correlation. Backed by the shared `watchdog_events` Mongo
 * collection (`src/shared/mongo-client.ts`) in production; see
 * `watchdog-event-repository.ts`.
 */
export interface WatchdogEventRepository {
  findRecent(options: {
    sinceMs: number;
    excludeDomain?: WatchdogDomain;
  }): Promise<WatchdogEventSummary[]>;
}
