import { randomUUID } from 'node:crypto';

import { emitWatchdogEvent, type WatchdogDomain, type WatchdogEvent } from '../../shared/event-bus';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';
import { logger } from '../../shared/logger';

import { ALLOWED_EGRESS_SERVICES } from './allowed-egress.config';
import { createDefaultCommandRunner } from './command-runner';
import { loadNetworkWatcherConfig, type NetworkWatcherConfig } from './config';
import {
  type BanCounts,
  detectBanSpike,
  detectOutboundAnomalies,
  detectUnexpectedPorts,
  toBanCounts,
} from './detectors';
import { EXPECTED_OPEN_PORTS } from './expected-ports.config';
import { getAllJailStatuses } from './fail2ban-client';
import { listContainerOutboundConnections } from './outbound-monitor';
import { scanListeningPorts } from './port-scanner';
import type { CommandRunner } from './types';

const WATCHDOG_DOMAIN: WatchdogDomain = 'network';
const WATCHDOG_SOURCE_PREFIX = 'claw-security-watchdog/watchers/network';

export interface NetworkWatcherOptions {
  /** Overrides on top of `loadNetworkWatcherConfig()`. */
  config?: Partial<NetworkWatcherConfig>;
  /** Injected for tests; defaults to a real shell-out runner. */
  run?: CommandRunner;
  /** Overridable allow-list; defaults to `EXPECTED_OPEN_PORTS` (expected-ports.config.ts). */
  expectedPorts?: readonly number[];
  /** Overrides how a finding is published. Defaults to `emitWatchdogEvent`. Test hook. */
  publish?: (event: WatchdogEvent) => void;
}

interface RunningWatcher {
  timer: ReturnType<typeof setInterval>;
  /** Set while a check is running, so `stop()` and overlapping timers do not race. */
  checking: boolean;
}

const watcherState: { running: RunningWatcher | null; previousBanCounts: BanCounts | undefined } = {
  running: null,
  previousBanCounts: undefined,
};

function buildEvent(
  source: string,
  severity: WatchdogEvent['severity'],
  summary: string,
  rawEvidence: Record<string, unknown>,
): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: WATCHDOG_DOMAIN,
    severity,
    source,
    detectedAt: new Date().toISOString(),
    summary,
    rawEvidence,
  };
}

/** Runs one full network check (ports, fail2ban, outbound) and publishes any resulting events. */
export async function runNetworkCheckOnce(options: NetworkWatcherOptions = {}): Promise<void> {
  const config = { ...loadNetworkWatcherConfig(), ...options.config };
  const baseRun = options.run ?? createDefaultCommandRunner();
  const collectorState = { portScanFailed: false };
  const run: CommandRunner = async (command, args) => {
    const result = await baseRun(command, args);
    if (command === 'ss' && result.exitCode !== 0) collectorState.portScanFailed = true;
    return result;
  };
  const expectedPorts = options.expectedPorts ?? EXPECTED_OPEN_PORTS;
  const publish = options.publish ?? emitWatchdogEvent;

  const openPorts = await scanListeningPorts(run);
  for (const anomaly of detectUnexpectedPorts(openPorts, expectedPorts)) {
    publish(
      buildEvent(
        `${WATCHDOG_SOURCE_PREFIX}/port-scanner`,
        'suspicious',
        `Unexpected open port ${anomaly.port}`,
        {
          port: anomaly.port,
        },
      ),
    );
  }

  const jailStatuses = await getAllJailStatuses(run);
  const currentBanCounts = toBanCounts(jailStatuses);
  const spike = detectBanSpike(
    watcherState.previousBanCounts,
    currentBanCounts,
    config.banSpikeThreshold,
  );
  watcherState.previousBanCounts = currentBanCounts;
  if (spike) {
    publish(
      buildEvent(
        `${WATCHDOG_SOURCE_PREFIX}/fail2ban`,
        'confirmed-threat',
        `fail2ban ban spike: ${spike.totalDelta} new ban(s) across ${Object.keys(spike.byJail).length} jail(s)`,
        { totalDelta: spike.totalDelta, byJail: spike.byJail },
      ),
    );
  }

  const connections = await listContainerOutboundConnections(run, config.monitoredContainers);
  if (collectorState.portScanFailed) {
    reportWatcherIdle(
      'network',
      'host-collector-missing',
      'The host tools the network watcher reads (ss, fail2ban) are not available here.',
    );
  } else {
    reportWatcherActive('network', 'Scanning ports, bans and outbound connections.');
  }
  for (const connection of detectOutboundAnomalies(connections, ALLOWED_EGRESS_SERVICES)) {
    publish(
      buildEvent(
        `${WATCHDOG_SOURCE_PREFIX}/outbound-monitor`,
        'suspicious',
        `Unexpected outbound connection from ${connection.containerName} to ${connection.remoteAddress}:${connection.remotePort}`,
        {
          containerName: connection.containerName,
          remoteAddress: connection.remoteAddress,
          remotePort: connection.remotePort,
          protocol: connection.protocol,
        },
      ),
    );
  }
}

/**
 * Starts the scheduled network check (ports vs allow-list, fail2ban ban-spike, unexpected
 * outbound connections). Calling `start()` while already running is a no-op after `stop()`-ing
 * the previous run, matching every other watcher in this service.
 */
export function start(options: NetworkWatcherOptions = {}): void {
  if (watcherState.running) stop();

  const config = { ...loadNetworkWatcherConfig(), ...options.config };
  watcherState.previousBanCounts = undefined;

  const watcher: RunningWatcher = {
    timer: null as unknown as ReturnType<typeof setInterval>,
    checking: false,
  };
  watcher.timer = setInterval(() => {
    if (watcher.checking) return;
    watcher.checking = true;
    void runNetworkCheckOnce(options)
      .catch((error: unknown) => {
        // A failed check must never crash the watcher loop; the next tick just tries again.
        logger.error(
          { error: error instanceof Error ? error.message : String(error) },
          '[watchdog:network] check failed',
        );
      })
      .finally(() => {
        watcher.checking = false;
      });
  }, config.intervalMs);
  watcher.timer.unref?.();

  watcherState.running = watcher;
}

/** Stops the watcher started by `start()` and resets its ban-count baseline. Safe to call when not running. */
export function stop(): void {
  if (!watcherState.running) return;
  clearInterval(watcherState.running.timer);
  watcherState.running = null;
  watcherState.previousBanCounts = undefined;
}
