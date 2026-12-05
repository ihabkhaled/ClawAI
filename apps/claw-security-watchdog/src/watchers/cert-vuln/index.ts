import {
  defaultCertVulnWatcherDeps,
  startCertVulnWatcher,
  type CertVulnWatcherDeps,
  type CertVulnWatcherHandle,
} from './watcher.js';

export type { CertVulnWatcherConfig } from './config.js';
export { loadCertVulnWatcherConfig } from './config.js';
export type {
  CertExpiryCheck,
  CertExpiryFetcher,
  VulnBaselineRepository,
  VulnFinding,
  VulnScanner,
  WatchdogEventRepository,
  WatchdogEventSummary,
} from './types.js';
export type { CertVulnWatcherDeps, CertVulnWatcherHandle } from './watcher.js';
export {
  defaultCertVulnWatcherDeps,
  runCertCheck,
  runVulnScan,
  startCertVulnWatcher,
} from './watcher.js';

/** Holds the running watcher's handle, if any. A `const` object property, never a reassigned module-scoped `let`, so `start`/`stop` stay idempotent without a forbidden mutable top-level binding. */
const runningWatcher: { handle: CertVulnWatcherHandle | undefined } = { handle: undefined };

export interface StartCertVulnWatcherOptions {
  /** Working directory the vulnerability scanner runs in. Defaults to `process.cwd()`. */
  serviceCwd?: string;
  /** Service name recorded on findings/correlation. Defaults to `claw-security-watchdog`. */
  serviceName?: string;
  /** Overrides for any part of the production dependency set (tests should prefer `startCertVulnWatcher` directly instead). */
  deps?: Partial<CertVulnWatcherDeps>;
}

/**
 * Starts the cert-expiry + dependency-vulnerability watcher using real
 * defaults (TLS handshakes, osv-scanner/npm audit, and the shared Mongo
 * collections), unless overridden via `options.deps`. A no-op if already
 * started. This is the entry point `src/main.ts` dynamically imports and
 * calls for every directory under `src/watchers/`.
 */
export async function start(options: StartCertVulnWatcherOptions = {}): Promise<void> {
  if (runningWatcher.handle) return;
  const defaults = await defaultCertVulnWatcherDeps(
    options.serviceCwd ?? process.cwd(),
    options.serviceName ?? 'claw-security-watchdog',
  );
  runningWatcher.handle = startCertVulnWatcher({ ...defaults, ...options.deps });
}

/** Stops the watcher's timers. Safe to call even when it was never started. */
export function stop(): void {
  runningWatcher.handle?.stop();
  runningWatcher.handle = undefined;
}
