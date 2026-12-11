import type { IncomingMessage } from 'node:http';
import { modelMatchKey } from '@claw/shared-utilities/model-match-key';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { readCappedJsonBody } from '../alerting/http/read-capped-json-body';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import {
  AI_MAX_CALLS_PER_HOUR,
  AI_MAX_CALLS_PER_MINUTE,
  AI_PROVIDERS,
  AI_RECENT_ANALYSES,
} from './ai-alerts.constants';
import type { AiAnalysis, AiSettings, AiSettingsInput } from './ai-alerts.types';
import { asAiProvider, isModelId } from './ai-input';
import { getAiAlertsRuntime, type AiAlertsRuntime } from './index';

const BASE = '/api/admin/watchdog/ai';
const ANALYSIS_PATH = /^\/api\/admin\/watchdog\/ai\/analyses\/([A-Za-z0-9_-]{1,64})$/u;

/** These routes read and save; nothing handed to them can run a model (ADR-290). */
type AiStores = Pick<AiAlertsRuntime, 'settings' | 'throttle' | 'analyses' | 'isModelOffered'>;

export interface AiAlertsRouteDeps {
  runtime?: () => AiStores;
  sessions?: SessionStateLookup;
}

export function parseAiSettings(body: unknown): AiSettingsInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const provider = asAiProvider(input['provider']);
  const model = input['model'];
  if (typeof input['enabled'] !== 'boolean' || provider === undefined) {
    throw new HttpError(400, 'INVALID_INPUT', 'enabled and provider are required');
  }
  if (!isModelId(model)) {
    throw new HttpError(400, 'INVALID_INPUT', 'model is not a valid model name');
  }
  return { enabled: input['enabled'], provider, model };
}

/**
 * What may be stored. A new or changed model must be one the catalogue offers (rules/71); the
 * stored one is never asked about, and switching off always works without storing an unchecked one.
 */
async function checkedSettings(stores: AiStores, input: AiSettingsInput): Promise<AiSettingsInput> {
  const stored = await stores.settings.get();
  const unchanged =
    modelMatchKey(input.provider, input.model) === modelMatchKey(stored.provider, stored.model);
  if (unchanged) return input;
  const offered = await stores.isModelOffered({ provider: input.provider, model: input.model });
  if (offered === true) return input;
  if (!input.enabled) return { enabled: false, provider: stored.provider, model: stored.model };
  if (offered === null) {
    throw new HttpError(503, 'AI_CATALOG_UNAVAILABLE', 'The model list cannot be read right now');
  }
  throw new HttpError(400, 'AI_MODEL_UNKNOWN', 'The platform does not offer this chat model');
}

function analysisView(analysis: AiAnalysis): Record<string, unknown> {
  return {
    alertId: analysis.alertId,
    status: analysis.status,
    verdict: analysis.verdict,
    failure: analysis.failure,
    model: analysis.model,
    automatic: analysis.requestedByUserId === null,
    createdAt: analysis.createdAt.toISOString(),
  };
}

function settingsView(settings: AiSettings): Record<string, unknown> {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    model: settings.model,
    updatedAt: settings.updatedAt?.toISOString() ?? null,
    updatedByUserId: settings.updatedByUserId,
  };
}

async function overview(stores: AiStores): Promise<Record<string, unknown>> {
  const [settings, callsLastHour, recent] = await Promise.all([
    stores.settings.get(),
    stores.throttle.callsLastHour(new Date()),
    stores.analyses.recent(AI_RECENT_ANALYSES),
  ]);
  return {
    settings: settingsView(settings),
    providers: AI_PROVIDERS,
    limits: {
      callsLastHour,
      maxCallsPerHour: AI_MAX_CALLS_PER_HOUR,
      maxCallsPerMinute: AI_MAX_CALLS_PER_MINUTE,
    },
    analyses: recent.map(analysisView),
  };
}

/** The AI analysis API. null when the path and method are not one of ours. */
export async function routeAiAlerts(
  request: IncomingMessage,
  url: URL,
  deps: AiAlertsRouteDeps = {},
): Promise<RouteResult | null> {
  const method = request.method ?? 'GET';
  const isOverview = method === 'GET' && url.pathname === BASE;
  const isSettings = method === 'POST' && url.pathname === `${BASE}/settings`;
  const alertId = method === 'GET' ? ANALYSIS_PATH.exec(url.pathname)?.[1] : undefined;
  if (!isOverview && !isSettings && alertId === undefined) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  const stores = (deps.runtime ?? getAiAlertsRuntime)();

  if (isSettings) {
    const input = parseAiSettings(await readCappedJsonBody(request));
    await stores.settings.save(await checkedSettings(stores, input), admin.id, new Date());
    return { statusCode: 200, body: await overview(stores) };
  }
  if (alertId === undefined) return { statusCode: 200, body: await overview(stores) };
  const [settings, analysis] = await Promise.all([
    stores.settings.get(),
    stores.analyses.get(alertId),
  ]);
  return {
    statusCode: 200,
    body: {
      enabled: settings.enabled,
      analysis: analysis === null ? null : analysisView(analysis),
    },
  };
}
