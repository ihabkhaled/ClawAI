import type { WatchdogModelRef } from './watchdog-model-ref.type.js';

/**
 * The shape the AI-analysis pipeline reads from Mongo collection
 * `watchdog_model_config` — one row per role. This is the CONTRACT the
 * pipeline team is building against; do not change the field names without
 * coordinating with that work.
 */
export interface WatchdogModelRoleConfig {
  role: string;
  primary: WatchdogModelRef;
  fallbacks: WatchdogModelRef[];
}

/** The same row as the admin API returns it — the contract plus bookkeeping. */
export interface WatchdogModelRoleConfigView extends WatchdogModelRoleConfig {
  id: string;
  updatedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}
