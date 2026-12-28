// `/api/admin/watchdog/tunable-settings`: the registry settings this service owns (rules/76).
import type { IncomingMessage } from 'node:http';
import {
  applySettingUpdate,
  isValidSettingKey,
  resetSetting,
  SETTING_HISTORY_DEFAULT_LIMIT,
  settingResetRequestSchema,
  settingUpdateRequestSchema,
  type SettingActor,
  type SettingMutationResult,
  type SettingsStore,
  toSettingView,
} from '@claw/shared-settings';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { readCappedJsonBody } from '../alerting/http/read-capped-json-body';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { logger } from '../shared/logger';
import type { EvidenceLimitsReader } from './evidence-limits';
import { evidenceSettingsRegistry as registry } from './evidence.settings';

export const EVIDENCE_SETTINGS_PATH = '/api/admin/watchdog/tunable-settings';

export interface EvidenceSettingsRouteDeps {
  store: SettingsStore;
  limits: EvidenceLimitsReader;
  sessions?: SessionStateLookup;
}

async function listSettings(store: SettingsStore, actor: SettingActor): Promise<RouteResult> {
  const stored = new Map((await store.list()).map((row) => [row.key, row]));
  const items = registry.definitions.map((definition) =>
    toSettingView(definition, stored.get(definition.key), actor),
  );
  return { statusCode: 200, body: { scope: registry.scope, items } };
}

async function change(
  request: IncomingMessage,
  key: string,
  actor: SettingActor,
  store: SettingsStore,
): Promise<SettingMutationResult> {
  const body = await readCappedJsonBody(request);
  if (request.method === 'PUT') {
    const update = settingUpdateRequestSchema.safeParse(body);
    if (!update.success) throw new HttpError(400, 'INVALID_INPUT', 'Request body is invalid');
    return applySettingUpdate(store, registry, { key, ...update.data }, actor);
  }
  const reset = settingResetRequestSchema.safeParse(body);
  if (!reset.success) throw new HttpError(400, 'INVALID_INPUT', 'Request body is invalid');
  return resetSetting(store, registry, { key, ...reset.data }, actor);
}

/** null when the path and method are not one of ours. */
export async function routeEvidenceSettings(
  request: IncomingMessage,
  url: URL,
  deps: EvidenceSettingsRouteDeps,
): Promise<RouteResult | null> {
  if (
    url.pathname !== EVIDENCE_SETTINGS_PATH &&
    !url.pathname.startsWith(`${EVIDENCE_SETTINGS_PATH}/`)
  ) {
    return null;
  }
  const [key, tail, extra] = url.pathname.slice(EVIDENCE_SETTINGS_PATH.length + 1).split('/');
  const method = request.method ?? 'GET';
  const isList = method === 'GET' && (key === undefined || key === '');
  const isHistory = method === 'GET' && tail === 'history';
  const isChange = (method === 'PUT' || method === 'DELETE') && tail === undefined;
  if (extra !== undefined || (!isList && !isHistory && !isChange)) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  // The route is ADMIN only, and ADMIN passes every permission check.
  const actor: SettingActor = { id: admin.id, canEdit: true };
  if (isList) return listSettings(deps.store, actor);
  if (key === undefined || !isValidSettingKey(key) || !registry.has(key)) {
    throw new HttpError(404, 'SETTING_UNKNOWN_KEY', 'Unknown setting');
  }
  if (isHistory) {
    return { statusCode: 200, body: await deps.store.history(key, SETTING_HISTORY_DEFAULT_LIMIT) };
  }
  const result = await change(request, key, actor, deps.store);
  if (!result.ok) throw new HttpError(result.status, result.error.code, result.error.message);
  await deps.limits.refresh();
  logger.info({ adminId: admin.id, key, method }, 'watchdog setting changed by an admin');
  return { statusCode: 200, body: result.view };
}
