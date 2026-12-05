import type { WatchdogModelRef } from './watchdog-model-ref.type.js';

/**
 * The Mongo document shape in `watchdog_model_config`. `role`, `primary` and
 * `fallbacks` are the AI-analysis pipeline's contract
 * (`WatchdogModelRoleConfig`) — do not rename them without coordinating with
 * that work. `_id` is the role itself: one document per role, so a PUT is a
 * plain upsert keyed on `_id` with no separate uniqueness check needed.
 */
export type WatchdogModelRoleConfigDocument = {
  _id: string;
  role: string;
  primary: WatchdogModelRef;
  fallbacks: WatchdogModelRef[];
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};
