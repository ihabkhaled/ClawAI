import { randomUUID } from 'node:crypto';

import { emitWatchdogEvent, type WatchdogDomain, type WatchdogEvent } from '../../shared/event-bus';
import { reportWatcherActive } from '../../self-protection/watcher-reporter';
import { logger } from '../../shared/logger';
import { sharedOutboundWatch, type OutboundWatch } from '../../signals/outbound/outbound-watch';

import { ALLOWED_EGRESS_SERVICES } from './allowed-egress.config';
import {
  loadHostCollectorDir,
  readCollectorFile,
  reportCollectorProblem,
  type CollectorReadResult,
} from './collector-reader';
import { loadNetworkWatcherConfig, type NetworkWatcherConfig } from './config';
import {
  type BanCounts,
  detectBanSpike,
  detectOutboundAnomalies,
  detectUnexpectedPorts,
  toBanCounts,
} from './detectors';
import { EgressAllowCache, resolveWithDns, type HostResolver } from './egress-resolver';
import { EXPECTED_OPEN_PORTS, PROCESS_BOUND_PORTS } from './expected-ports.config';
import {
  getPublicPortOwners,
  getPubliclyListeningPorts,
  parseFail2banSnapshot,
  parseNetworkSnapshot,
} from './snapshot-parsers';

const WATCHDOG_DOMAIN: WatchdogDomain = 'network';
const WATCHDOG_SOURCE_PREFIX = 'claw-security-watchdog/watchers/network';

export interface NetworkWatcherOptions {
  /** Overrides on top of `loadNetworkWatcherConfig()`. */
  config?: Partial<NetworkWatcherConfig>;
  /** Host collector directory; defaults to `WATCHDOG_HOST_COLLECTOR_DIR` or `/host-collector`. */
  collectorDir?: string;
  /** Clock for the staleness check. Test hook. */
  now?: () => number;
  /** Overridable allow-list; defaults to `EXPECTED_OPEN_PORTS` (expected-ports.config.ts). */
  expectedPorts?: readonly number[];
  /** DNS lookup for the per-service allowed destinations. Test hook. */
  resolveHost?: HostResolver;
  /** Overrides how a finding is published. Defaults to `emitWatchdogEvent`. Test hook. */
  publish?: (event: WatchdogEvent) => void;
  /** New destinations right after an attack (ADR-283). Test hook. */
  outboundWatch?: Pick<OutboundWatch, 'observe'>;
}

interface RunningWatcher {
  timer: ReturnType<typeof setInterval>;
  /** Set while a check is running, so `stop()` and overlapping timers do not race. */
  checking: boolean;
}

/** A standing condition (an open port, an outbound connection) is one event, repeated at most this often while it persists. */
const REPEAT_REPORT_MS = 6 * 60 * 60 * 1000;

const watcherState: {
  running: RunningWatcher | null;
  previousBanCounts: BanCounts | undefined;
  lastReportedAt: Map<string, number>;
  egressAllowed: EgressAllowCache;
} = {
  running: null,
  previousBanCounts: undefined,
  lastReportedAt: new Map<string, number>(),
  egressAllowed: new EgressAllowCache(),
};

/** True when this condition has not been reported in the last `REPEAT_REPORT_MS`; records the report. */
function shouldReport(key: string, nowMs: number): boolean {
  const last = watcherState.lastReportedAt.get(key);
  if (last !== undefined && nowMs - last < REPEAT_REPORT_MS) return false;
  watcherState.lastReportedAt.set(key, nowMs);
  return true;
}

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

/**
 * Runs one network check from the host collector's `network.json` and `fail2ban.json` (the container has no
 * ss or fail2ban-client). A missing, stale or unreadable snapshot makes the watcher idle with the reason, never
 * "all fine".
 */
export async function runNetworkCheckOnce(options: NetworkWatcherOptions = {}): Promise<void> {
  const config = { ...loadNetworkWatcherConfig(), ...options.config };
  const dir = options.collectorDir ?? loadHostCollectorDir();
  const nowMs = (options.now ?? Date.now)();
  const expectedPorts = options.expectedPorts ?? EXPECTED_OPEN_PORTS;
  const publish = options.publish ?? emitWatchdogEvent;

  const [networkFile, fail2banFile] = await Promise.all([
    readCollectorFile(dir, 'network.json', nowMs),
    readCollectorFile(dir, 'fail2ban.json', nowMs),
  ]);
  const networkUsable = networkFile.status === 'ok';
  let fail2banProblem: CollectorReadResult | null =
    fail2banFile.status === 'ok' ? null : fail2banFile;

  if (networkFile.status === 'ok') {
    const snapshot = parseNetworkSnapshot(networkFile.data);
    const openPorts = getPubliclyListeningPorts(snapshot.listening);
    for (const anomaly of detectUnexpectedPorts(openPorts, expectedPorts)) {
      const owners = getPublicPortOwners(snapshot.listening, anomaly.port);
      const requiredOwner = PROCESS_BOUND_PORTS.get(anomaly.port);
      if (requiredOwner !== undefined && owners.every((owner) => owner === requiredOwner)) continue;
      if (!shouldReport(`port:${anomaly.port}`, nowMs)) continue;
      publish(
        buildEvent(
          `${WATCHDOG_SOURCE_PREFIX}/port-scanner`,
          'suspicious',
          `Unexpected open port ${anomaly.port}`,
          { kind: 'unexpected-open-port', port: anomaly.port, processes: owners },
        ),
      );
    }
    await watcherState.egressAllowed.refresh(options.resolveHost ?? resolveWithDns, nowMs);
    const unexpected = detectOutboundAnomalies(
      snapshot.connections.filter((c) => config.monitoredContainers.includes(c.containerName)),
      ALLOWED_EGRESS_SERVICES,
    ).filter((connection) => !watcherState.egressAllowed.allows(connection));
    await (options.outboundWatch ?? sharedOutboundWatch).observe(unexpected, nowMs, publish);
    for (const connection of unexpected) {
      const key = `out:${connection.containerName}:${connection.remoteAddress}:${connection.remotePort}`;
      if (!shouldReport(key, nowMs)) continue;
      publish(
        buildEvent(
          `${WATCHDOG_SOURCE_PREFIX}/outbound-monitor`,
          'suspicious',
          `Unexpected outbound connection from ${connection.containerName} to ${connection.remoteAddress}:${connection.remotePort}`,
          {
            kind: 'unexpected-outbound',
            containerName: connection.containerName,
            remoteAddress: connection.remoteAddress,
            remotePort: connection.remotePort,
            protocol: connection.protocol,
          },
        ),
      );
    }
  }

  if (fail2banFile.status === 'ok') {
    const jails = parseFail2banSnapshot(fail2banFile.data);
    if (jails === null) {
      fail2banProblem = {
        status: 'unreadable',
        fileName: 'fail2ban.json',
        message: 'fail2ban.json has no jails list.',
      };
    } else {
      const currentBanCounts = toBanCounts(jails);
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
            { kind: 'fail2ban-ban-spike', totalDelta: spike.totalDelta, byJail: spike.byJail },
          ),
        );
      }
    }
  }

  // The first problem wins the heartbeat message; the half that still works keeps running above.
  if (!networkUsable) reportCollectorProblem('network', networkFile);
  else if (fail2banProblem) reportCollectorProblem('network', fail2banProblem);
  else
    reportWatcherActive(
      'network',
      'Reading ports, bans and outbound connections from the host collector.',
    );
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
  watcherState.lastReportedAt.clear();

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
  watcherState.lastReportedAt.clear();
}
