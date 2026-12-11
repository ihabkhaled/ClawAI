import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  signTestAccessToken,
  TEST_JWT_SECRET,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { HttpError } from '../../alerting/http/http-error';
import { routeAiAlerts } from '../ai-alerts.routes';
import { AlertAnalyst } from '../alert-analyst';
import type { AiAlertsRuntime } from '../index';
import {
  ALERT_ID,
  ENABLED,
  FakeAiAlerts,
  FakeAiAnalyses,
  FakeAiSettings,
  FakeAiUsage,
  GOOD_REPLY,
} from './support/fakes';

const bearer = (role: UserRole = UserRole.ADMIN): string =>
  `Bearer ${signTestAccessToken({ role })}`;

const SETTINGS = {
  enabled: true,
  provider: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  dailyCapUsd: 1,
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 5,
};

describe('AI analysis routes', () => {
  let server: Server;
  let base: string;
  let settings: FakeAiSettings;
  let usage: FakeAiUsage;

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    authorization: string | null = bearer(),
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${base}/api/admin/watchdog/${path}`, {
      method,
      headers: authorization === null ? {} : { authorization },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    settings = new FakeAiSettings();
    settings.value = { ...ENABLED, enabled: false };
    usage = new FakeAiUsage();
    const analyses = new FakeAiAnalyses();
    const runtime: AiAlertsRuntime = {
      settings,
      usage,
      analyses,
      analyst: new AlertAnalyst({
        settings,
        usage,
        analyses,
        alerts: new FakeAiAlerts(),
        callModel: async () => ({ content: GOOD_REPLY, inputTokens: 1, outputTokens: 1 }),
      }),
    };
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      response.setHeader('content-type', 'application/json');
      void routeAiAlerts(request, url, {
        runtime: () => runtime,
        sessions: async () => ({ revoked: false, passwordChangeSatisfied: false }),
      })
        .then((result) => {
          response.statusCode = result?.statusCode ?? 404;
          response.end(JSON.stringify(result?.body ?? {}));
        })
        .catch((error: unknown) => {
          response.statusCode = error instanceof HttpError ? error.statusCode : 500;
          response.end(
            JSON.stringify({ errorCode: error instanceof HttpError ? error.errorCode : 'X' }),
          );
        });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
  });

  it.each([
    ['GET', 'ai'],
    ['POST', 'ai/settings'],
    ['GET', `ai/analyses/${ALERT_ID}`],
    ['POST', `ai/analyses/${ALERT_ID}`],
  ])('%s %s is for admins only', async (method, path) => {
    expect((await call(method, path, undefined, null)).status).toBe(401);
    expect((await call(method, path, undefined, bearer(UserRole.USER))).status).toBe(403);
    expect(usage.usage.calls).toBe(0);
  });

  it('starts off and refuses to analyse until switched on', async () => {
    expect((await call('GET', 'ai')).body).toMatchObject({ settings: { enabled: false } });
    expect(await call('POST', `ai/analyses/${ALERT_ID}`)).toMatchObject({
      status: 409,
      body: { errorCode: 'AI_DISABLED' },
    });
    expect((await call('POST', 'ai/settings', SETTINGS)).body).toMatchObject({
      settings: { enabled: true, dailyCapUsd: 1, updatedByUserId: 'user-1' },
    });
    const analysed = await call('POST', `ai/analyses/${ALERT_ID}`);
    expect(analysed.body).toMatchObject({
      analysis: { status: 'done', verdict: { assessment: 'likely-real' } },
    });
    expect((await call('GET', `ai/analyses/${ALERT_ID}`)).body).toMatchObject({
      enabled: true,
      analysis: { alertId: ALERT_ID },
    });
    expect((await call('GET', 'ai')).body).toMatchObject({ today: { calls: 1, maxCalls: 200 } });
  });

  it.each([
    { ...SETTINGS, dailyCapUsd: 1_000 },
    { ...SETTINGS, dailyCapUsd: 0 },
    { ...SETTINGS, provider: 'EVIL' },
    { ...SETTINGS, model: 'x y; rm' },
    { ...SETTINGS, inputUsdPerMillion: 0 },
    { ...SETTINGS, enabled: 'yes' },
    null,
  ])('refuses bad settings %#', async (body) => {
    expect((await call('POST', 'ai/settings', body)).status).toBe(400);
    expect(settings.value.enabled).toBe(false);
  });

  it('refuses to switch on with a limit one analysis cannot fit into', async () => {
    // At 1 and 5 dollars per million the worst case of one call is a little over 2 cents.
    const small = { ...SETTINGS, inputUsdPerMillion: 1, outputUsdPerMillion: 5, dailyCapUsd: 0.02 };
    expect(await call('POST', 'ai/settings', small)).toMatchObject({
      status: 400,
      body: { errorCode: 'AI_CAP_TOO_SMALL' },
    });
    expect(settings.value.enabled).toBe(false);
    // The smallest accepted limit really does allow an analysis.
    expect((await call('POST', 'ai/settings', { ...small, dailyCapUsd: 0.03 })).status).toBe(200);
    expect((await call('POST', `ai/analyses/${ALERT_ID}`)).status).toBe(200);
    // Switched off, the number does not matter.
    expect((await call('POST', 'ai/settings', { ...small, enabled: false })).status).toBe(200);
  });

  it('answers 429 once the budget is gone and 404 for an unknown alert', async () => {
    settings.value = ENABLED;
    expect((await call('POST', 'ai/analyses/unknown-alert')).status).toBe(404);
    usage.usage = { spentMicroUsd: 500_000, calls: 1 };
    expect((await call('POST', `ai/analyses/${ALERT_ID}`)).status).toBe(429);
  });
});
