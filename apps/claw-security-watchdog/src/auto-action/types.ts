/**
 * Shared types for the auto-action module.
 *
 * This module is the single most security-sensitive part of the watchdog
 * service: it is the one place that can turn an AI verdict into a real,
 * live side effect. Every type here exists to make the unsafe path (acting
 * on something that isn't a known-safe, reversible, well-correlated signal)
 * impossible to express, not just unlikely.
 */

import type { AutoActionType } from './action-catalog';

/**
 * A verdict document written by AI-analysis to the `watchdog_findings`
 * Mongo collection. Only `recommendedAction: 'auto-act'` findings are ever
 * handed to {@link AutoActionExecutor}; callers are expected to filter the
 * collection query themselves (`{ recommendedAction: 'auto-act' }`) — the
 * executor defensively re-checks this too (see
 * `auto-action-executor.ts`).
 *
 * Contract note: for a finding to be actionable at all, AI-analysis must
 * also propose a concrete, closed-enum action via `proposedAction`. A
 * finding with `recommendedAction: 'auto-act'` but no `proposedAction`, or
 * one naming a `type` outside {@link AutoActionType}, is never executed —
 * it is rejected and logged as `rejected-not-whitelisted`.
 */
export interface WatchdogFindingDocument {
  /** Finding id (Mongo `_id` as a string, or an application-assigned id). */
  id: string;
  /** Watcher domain the AI-analysis verdict is about, e.g. 'log', 'network'. */
  domain: string;
  /** The subject of the finding: usually a source IP, sometimes an API key id. */
  source: string;
  recommendedAction: 'none' | 'alert' | 'auto-act';
  /** AI-analysis's confidence in this verdict, in [0, 1]. */
  confidence: number;
  summary: string;
  detectedAt: Date;
  evidence: unknown;
  /** The specific whitelisted action AI-analysis proposes, if any. */
  proposedAction?: {
    type: AutoActionType;
    /** Source IP for an IP-scoped action, or API key id for a key-scoped action. */
    target: string;
  };
}

/**
 * A single correlation signal read from the `watchdog_events` collection
 * (the raw per-watcher event feed — see `src/shared/event-bus.ts`), used to
 * check that a source was independently flagged by more than one watcher
 * domain before a real action is ever taken on it.
 */
export interface WatchdogEventRecord {
  id: string;
  domain: string;
  severity: 'info' | 'suspicious' | 'confirmed-threat';
  source: string;
  detectedAt: Date;
  summary: string;
}
