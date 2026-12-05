import {
  deleteWatchdogModelRoleConfig,
  findWatchdogModelRoleConfigByRole,
  listWatchdogModelRoleConfigs,
  upsertWatchdogModelRoleConfig,
} from '../repositories/watchdog-model-role-config.repository.js';
import { validateWatchdogModelRoleConfigBody } from '../validation/validate-watchdog-model-role-config-input.js';
import { WatchdogHttpError } from '../types/http-route.types.js';
import type { WatchdogModelRoleConfigDocument } from '../types/watchdog-model-role-config-document.type.js';
import type { WatchdogModelRoleConfigView } from '../types/watchdog-model-role-config.types.js';

/**
 * Billing isolation: the AI calls this config feeds (triage/deep-analysis/etc.
 * run by the watchdog's own analysis pipeline, not this module) are an
 * internal security cost, never billed to any user — this service layer only
 * ever touches `watchdog_model_config`/`watchdog_settings` in the watchdog's
 * own database, and nothing here imports or calls any billing/quota/meter
 * table or package.
 */

function toView(document: WatchdogModelRoleConfigDocument): WatchdogModelRoleConfigView {
  return {
    id: document._id,
    role: document.role,
    primary: document.primary,
    fallbacks: document.fallbacks,
    updatedByUserId: document.updatedByUserId,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}

export async function listWatchdogModelRoles(): Promise<WatchdogModelRoleConfigView[]> {
  const documents = await listWatchdogModelRoleConfigs();
  return documents.map(toView);
}

export async function getWatchdogModelRole(role: string): Promise<WatchdogModelRoleConfigView> {
  const document = await findWatchdogModelRoleConfigByRole(role);
  if (document === null) {
    throw new WatchdogHttpError(404, 'NOT_FOUND', `No model config for role "${role}"`);
  }
  return toView(document);
}

export async function putWatchdogModelRole(
  role: string,
  body: unknown,
  updatedByUserId: string,
): Promise<WatchdogModelRoleConfigView> {
  const { primary, fallbacks } = validateWatchdogModelRoleConfigBody(body);
  const document = await upsertWatchdogModelRoleConfig(role, primary, fallbacks, updatedByUserId);
  return toView(document);
}

export async function deleteWatchdogModelRole(role: string): Promise<void> {
  const deleted = await deleteWatchdogModelRoleConfig(role);
  if (!deleted) {
    throw new WatchdogHttpError(404, 'NOT_FOUND', `No model config for role "${role}"`);
  }
}
