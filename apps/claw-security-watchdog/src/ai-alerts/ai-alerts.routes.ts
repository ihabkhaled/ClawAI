import type { IncomingMessage } from 'node:http';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { readCappedJsonBody } from '../alerting/http/read-capped-json-body';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import {
  AI_MAX_CALLS_PER_DAY,
  AI_MAX_DAILY_CAP_USD,
  AI_MAX_OUTPUT_TOKENS,
  AI_MAX_PROMPT_TOKENS,
  AI_MAX_USD_PER_MILLION,
  AI_MIN_DAILY_CAP_USD,
  AI_PROVIDERS,
  AI_RECENT_ANALYSES,
} from './ai-alerts.constants';
import type { AiAnalysis, AiSettings, AiSettingsInput } from './ai-alerts.types';
import { usageDay, type AnalyseRefusal } from './alert-analyst';
import { getAiAlertsRuntime, type AiAlertsRuntime } from './index';

const BASE = '/api/admin/watchdog/ai';
const ANALYSIS_PATH = /^\/api\/admin\/watchdog\/ai\/analyses\/([A-Za-z0-9_-]{1,64})$/u;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u;

const REFUSALS: Record<AnalyseRefusal, [number, string, string]> = {
  disabled: [409, 'AI_DISABLED', 'AI analysis is switched off'],
  'daily-cap': [429, 'AI_DAILY_CAP', "Today's AI budget is used up"],
  busy: [409, 'AI_BUSY', 'This alert is being analysed right now'],
  'alert-not-found': [404, 'NOT_FOUND', 'No alert with that id'],
};

export interface AiAlertsRouteDeps {
  runtime?: () => AiAlertsRuntime;
  sessions?: SessionStateLookup;
}

function amount(value: unknown, min: number, max: number, name: string): number {
  if (typeof value !== 'number' || !(value >= min && value <= max)) {
    throw new HttpError(400, 'INVALID_INPUT', `${name} must be between ${min} and ${max}`);
  }
  return value;
}

/**
 * The smallest daily limit that fits one analysis, in whole cents. The cost is booked at its worst
 * case before the call, so under this nothing would ever be analysed.
 */
function minDailyCapUsd(inputUsdPerMillion: number, outputUsdPerMillion: number): number {
  const microUsd =
    AI_MAX_PROMPT_TOKENS * inputUsdPerMillion + AI_MAX_OUTPUT_TOKENS * outputUsdPerMillion;
  return Math.ceil(microUsd / 10_000) / 100;
}

function requireRoomForOneAnalysis(input: AiSettingsInput): AiSettingsInput {
  const min = minDailyCapUsd(input.inputUsdPerMillion, input.outputUsdPerMillion);
  if (input.enabled && input.dailyCapUsd < min) {
    throw new HttpError(
      400,
      'AI_CAP_TOO_SMALL',
      `dailyCapUsd must be at least ${min.toFixed(2)} for one analysis at these prices`,
    );
  }
  return input;
}

export function parseAiSettings(body: unknown): AiSettingsInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const provider = AI_PROVIDERS.find((candidate) => candidate === input['provider']);
  const model = input['model'];
  if (typeof input['enabled'] !== 'boolean' || provider === undefined) {
    throw new HttpError(400, 'INVALID_INPUT', 'enabled and provider are required');
  }
  if (typeof model !== 'string' || !MODEL_NAME.test(model)) {
    throw new HttpError(400, 'INVALID_INPUT', 'model is not a valid model name');
  }
  return requireRoomForOneAnalysis({
    enabled: input['enabled'],
    provider,
    model,
    dailyCapUsd: amount(
      input['dailyCapUsd'],
      AI_MIN_DAILY_CAP_USD,
      AI_MAX_DAILY_CAP_USD,
      'dailyCapUsd',
    ),
    inputUsdPerMillion: amount(
      input['inputUsdPerMillion'],
      0.01,
      AI_MAX_USD_PER_MILLION,
      'inputUsdPerMillion',
    ),
    outputUsdPerMillion: amount(
      input['outputUsdPerMillion'],
      0.01,
      AI_MAX_USD_PER_MILLION,
      'outputUsdPerMillion',
    ),
  });
}

function analysisView(analysis: AiAnalysis): Record<string, unknown> {
  return {
    alertId: analysis.alertId,
    status: analysis.status,
    verdict: analysis.verdict,
    failure: analysis.failure,
    model: analysis.model,
    costUsd: analysis.costMicroUsd / 1_000_000,
    automatic: analysis.requestedByUserId === null,
    createdAt: analysis.createdAt.toISOString(),
  };
}

function settingsView(settings: AiSettings): Record<string, unknown> {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    model: settings.model,
    dailyCapUsd: settings.dailyCapUsd,
    inputUsdPerMillion: settings.inputUsdPerMillion,
    outputUsdPerMillion: settings.outputUsdPerMillion,
    updatedAt: settings.updatedAt?.toISOString() ?? null,
    updatedByUserId: settings.updatedByUserId,
  };
}

async function overview(runtime: AiAlertsRuntime): Promise<Record<string, unknown>> {
  const [settings, usage, recent] = await Promise.all([
    runtime.settings.get(),
    runtime.usage.get(usageDay(new Date())),
    runtime.analyses.recent(AI_RECENT_ANALYSES),
  ]);
  return {
    settings: settingsView(settings),
    providers: AI_PROVIDERS,
    today: {
      spentUsd: usage.spentMicroUsd / 1_000_000,
      calls: usage.calls,
      maxCalls: AI_MAX_CALLS_PER_DAY,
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
  const alertId =
    method === 'GET' || method === 'POST' ? ANALYSIS_PATH.exec(url.pathname)?.[1] : undefined;
  if (!isOverview && !isSettings && alertId === undefined) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  const runtime = (deps.runtime ?? getAiAlertsRuntime)();

  if (isSettings) {
    const input = parseAiSettings(await readCappedJsonBody(request));
    await runtime.settings.save(input, admin.id, new Date());
    return { statusCode: 200, body: await overview(runtime) };
  }
  if (alertId === undefined) return { statusCode: 200, body: await overview(runtime) };
  if (method === 'GET') {
    const [settings, analysis] = await Promise.all([
      runtime.settings.get(),
      runtime.analyses.get(alertId),
    ]);
    return {
      statusCode: 200,
      body: {
        enabled: settings.enabled,
        analysis: analysis === null ? null : analysisView(analysis),
      },
    };
  }
  const result = await runtime.analyst.analyse(alertId, admin.id);
  if (!result.ok) throw new HttpError(...REFUSALS[result.refusal]);
  return { statusCode: 200, body: { enabled: true, analysis: analysisView(result.analysis) } };
}
