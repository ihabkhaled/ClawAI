/**
 * The running self-protection: chains every stored event, re-checks the chain and the watchers on
 * a timer (so tampering raises an alert even when nobody asks), and keeps the last answer so a
 * burst of health requests costs one check, not one each.
 */

import { logger } from '../shared/logger';
import { MongoChainLedger, type ChainLedger } from './chain-ledger';
import { recordStoredEventsInChain } from './chain-logging';
import { ChainVerifier, pruneChain } from './chain-verifier';
import { ChainWriter } from './chain-writer';
import { loadSelfProtectionConfig } from './config';
import { getHeartbeatHealth } from './heartbeat-endpoint';
import { SilencingStateTracker } from './silencing-detection';
import type { HeartbeatHealthResult, SelfProtectionConfig, WatchdogEvent } from './types';
import type { WatcherHeartbeatRegistry } from './watcher-heartbeats';
import { getWatcherHeartbeatRegistry } from './watcher-reporter';

/** An answer this fresh is reused instead of checking again. */
export const HEALTH_MAX_AGE_MS = 30_000;
/** How often the service checks itself. */
export const SELF_CHECK_INTERVAL_MS = 60_000;

export interface SelfProtectionRuntimeOptions {
  config?: SelfProtectionConfig;
  ledger?: ChainLedger;
  registry?: WatcherHeartbeatRegistry;
  emit?: (event: WatchdogEvent) => void;
  now?: () => number;
}

export interface SelfProtectionRuntime {
  writer: ChainWriter;
  /** The current health, at most `HEALTH_MAX_AGE_MS` old. Rejects when it cannot be found out. */
  readHealth: () => Promise<HeartbeatHealthResult>;
  /** Starts chaining events and the timed self-check. Returns a stop function. */
  start: () => () => void;
}

export function createSelfProtectionRuntime(
  options: SelfProtectionRuntimeOptions = {},
): SelfProtectionRuntime {
  const config = options.config ?? loadSelfProtectionConfig();
  const ledger = options.ledger ?? new MongoChainLedger();
  const now = options.now ?? Date.now;
  const writer = new ChainWriter(ledger);
  const verifier = new ChainVerifier(ledger);
  const silencingTracker = new SilencingStateTracker();
  let last: { atMs: number; health: HeartbeatHealthResult } | null = null;
  let inFlight: Promise<HeartbeatHealthResult> | null = null;

  const check = async (): Promise<HeartbeatHealthResult> => {
    const health = await getHeartbeatHealth({
      verifyChain: () => verifier.step(),
      // The process singleton the watchers report into, never a private empty registry.
      heartbeatRegistry: options.registry ?? getWatcherHeartbeatRegistry(),
      expectedWatchers: config.expectedWatchers,
      emitSilencingEvents: true,
      emit: options.emit,
      silencingTracker,
      isChainBeingWritten: () => writer.isHealthy(),
    });
    // Never prune a chain that does not verify: that would delete the evidence.
    if (health.chain.valid) await pruneChain(ledger);
    last = { atMs: now(), health };
    return health;
  };

  const readHealth = (): Promise<HeartbeatHealthResult> => {
    if (last !== null && now() - last.atMs < HEALTH_MAX_AGE_MS) {
      return Promise.resolve(last.health);
    }
    inFlight ??= check().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  return {
    writer,
    readHealth,
    start: () => {
      const stopRecording = recordStoredEventsInChain(writer);
      const timer = setInterval(() => {
        void readHealth().catch((error: unknown) => {
          logger.warn({ error: String(error) }, 'self-check could not run');
        });
      }, SELF_CHECK_INTERVAL_MS);
      timer.unref();
      return () => {
        clearInterval(timer);
        stopRecording();
      };
    },
  };
}
