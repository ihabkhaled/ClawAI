import { randomUUID } from 'node:crypto';

import { emitWatchdogEvent } from '../../shared/event-bus.js';
import { reportWatcherActive } from '../../self-protection/watcher-reporter.js';
import { logger } from '../../shared/logger.js';

import { assessCertExpiry } from './cert-expiry.js';
import { loadCertVulnWatcherConfig, type CertVulnWatcherConfig } from './config.js';
import { escalatedSeverity } from './exploit-correlation.js';
import { TlsCertExpiryFetcher } from './tls-cert-fetcher.js';
import { MongoVulnBaselineRepository } from './vuln-baseline-repository.js';
import { diffAgainstBaseline } from './vuln-diff.js';
import { createVulnScanner } from './vuln-scanner.js';
import { MongoWatchdogEventRepository } from './watchdog-event-repository.js';

import type {
  CertExpiryFetcher,
  VulnBaselineRepository,
  VulnScanner,
  WatchdogEventRepository,
} from './types.js';

export interface CertVulnWatcherDeps {
  config: CertVulnWatcherConfig;
  certExpiryFetcher: CertExpiryFetcher;
  vulnScanner: VulnScanner;
  baselineRepository: VulnBaselineRepository;
  eventRepository: WatchdogEventRepository;
  now: () => Date;
}

export interface CertVulnWatcherHandle {
  stop: () => void;
  /** Runs one cert-check pass immediately; exported for tests and manual triggers. */
  runCertCheckOnce: () => Promise<void>;
  /** Runs one vuln-scan pass immediately; exported for tests and manual triggers. */
  runVulnScanOnce: () => Promise<void>;
}

/** Builds the real, production dependency set: live TLS handshakes, a repo-installed scanner, and the shared Mongo collections. */
export async function defaultCertVulnWatcherDeps(
  serviceCwd: string,
  serviceName: string,
): Promise<CertVulnWatcherDeps> {
  return {
    config: loadCertVulnWatcherConfig(),
    certExpiryFetcher: new TlsCertExpiryFetcher(),
    vulnScanner: await createVulnScanner(serviceCwd, serviceName),
    baselineRepository: new MongoVulnBaselineRepository(),
    eventRepository: new MongoWatchdogEventRepository(),
    now: (): Date => new Date(),
  };
}

/** `daysRemaining` is NaN when the certificate could not be read at all. */
function certEventKind(daysRemaining: number): string {
  if (Number.isNaN(daysRemaining)) return 'tls-cert-unreadable';
  return daysRemaining < 0 ? 'tls-cert-expired' : 'tls-cert-expiring-soon';
}

/**
 * Runs TLS-expiry checks for every configured domain and emits a `cert`
 * event per domain that is at or past a warning threshold (30/14/3 days, or
 * already expired).
 */
export async function runCertCheck(deps: CertVulnWatcherDeps): Promise<void> {
  for (const domain of deps.config.monitoredDomains) {
    const check = await deps.certExpiryFetcher.fetchExpiry(domain);
    const assessment = assessCertExpiry(check);
    if (!assessment) continue;
    emitWatchdogEvent({
      id: randomUUID(),
      domain: 'cert',
      severity: assessment.severity,
      source: domain,
      detectedAt: deps.now().toISOString(),
      summary: assessment.summary,
      rawEvidence: {
        kind: certEventKind(assessment.daysRemaining),
        domain: check.domain,
        expiresAt: check.expiresAt === null ? null : check.expiresAt.toISOString(),
        checkedAt: check.checkedAt.toISOString(),
        daysRemaining: assessment.daysRemaining,
        ...(check.error === undefined ? {} : { error: check.error }),
      },
    });
  }
}

/**
 * Runs one vulnerability scan, diffs it against the stored baseline, and
 * emits a `vuln` event per newly-seen critical/high finding — escalated to
 * 'confirmed-threat' when it correlates with recent suspicious activity
 * against the same service on another domain. Already-known findings are
 * never re-alerted.
 */
export async function runVulnScan(deps: CertVulnWatcherDeps): Promise<void> {
  const findings = await deps.vulnScanner.scan();
  const knownKeys = await deps.baselineRepository.loadKnownKeys();
  const newFindings = diffAgainstBaseline(findings, knownKeys);
  if (newFindings.length === 0) return;

  const recentEvents = await deps.eventRepository.findRecent({
    sinceMs: deps.now().getTime() - deps.config.exploitCorrelationWindowMs,
    excludeDomain: 'vuln',
  });

  for (const finding of newFindings) {
    const severity = escalatedSeverity(finding, recentEvents);
    emitWatchdogEvent({
      id: randomUUID(),
      domain: 'vuln',
      severity,
      source: finding.service,
      detectedAt: deps.now().toISOString(),
      summary:
        severity === 'confirmed-threat'
          ? `${finding.summary} — correlates with recent suspicious activity on ${finding.service}; may be actively exploited`
          : finding.summary,
      rawEvidence: {
        kind: 'new-vulnerability',
        key: finding.key,
        advisoryId: finding.advisoryId,
        packageName: finding.packageName,
        severity: finding.severity,
        service: finding.service,
        summary: finding.summary,
      },
    });
  }

  await deps.baselineRepository.recordNewFindings(newFindings);
}

/** A failed pass (Mongo briefly down, a missing auditor) is logged and retried on the next tick; it never escapes as an unhandled rejection that would stop the service. */
async function guardedPass(label: string, pass: () => Promise<void>): Promise<void> {
  try {
    await pass();
  } catch (error) {
    logger.warn(
      { error: error instanceof Error ? error.message : String(error) },
      `${label} failed`,
    );
  }
}

/** How often the watcher proves it is alive. Its scan passes run hours apart, far beyond the silence limit. */
const CERT_VULN_HEARTBEAT_MS = 60_000;

/** Starts the periodic cert-check and vuln-scan timers, running one pass of each immediately. */
export function startCertVulnWatcher(deps: CertVulnWatcherDeps): CertVulnWatcherHandle {
  const beat = (): void =>
    reportWatcherActive('cert-vuln', 'Certificate and vulnerability checks are scheduled.');
  const heartbeatTimer = setInterval(beat, CERT_VULN_HEARTBEAT_MS);
  heartbeatTimer.unref?.();
  beat();
  const certPass = (): void => void guardedPass('cert check', () => runCertCheck(deps));
  const vulnPass = (): void => void guardedPass('vulnerability scan', () => runVulnScan(deps));
  const certTimer =
    deps.config.monitoredDomains.length > 0
      ? setInterval(certPass, deps.config.certCheckIntervalMs)
      : undefined;
  const vulnTimer = setInterval(vulnPass, deps.config.vulnScanIntervalMs);

  certPass();
  vulnPass();

  return {
    stop: (): void => {
      if (certTimer) clearInterval(certTimer);
      clearInterval(vulnTimer);
      clearInterval(heartbeatTimer);
    },
    runCertCheckOnce: (): Promise<void> => runCertCheck(deps),
    runVulnScanOnce: (): Promise<void> => runVulnScan(deps),
  };
}
