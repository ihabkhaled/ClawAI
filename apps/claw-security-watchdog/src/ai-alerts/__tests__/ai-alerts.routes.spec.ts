import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  signTestAccessToken,
  TEST_JWT_SECRET,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { HttpError } from '../../alerting/http/http-error';
import { routeAiAlerts } from '../ai-alerts.routes';
import type { CallModel, IsModelOffered } from '../ai-alerts.types';
import { AlertAnalyst } from '../alert-analyst';
import type { AiAlertsRuntime } from '../index';
import {
  ALERT_ID,
  ENABLED,
  FakeAiAlerts,
  FakeAiAnalyses,
  FakeAiSettings,
  FakeAiThrottle,
  GOOD_REPLY,
} from './support/fakes';

const bearer = (role: UserRole = UserRole.ADMIN): string =>
  `Bearer ${signTestAccessToken({ role })}`;

const SETTINGS = { enabled: true, provider: 'GEMINI', model: 'gemini-3.1-flash-lite' };

const PROVIDERS = [
  'OPENAI',
  'ANTHROPIC',
  'GEMINI',
  'DEEPSEEK',
  'GROK',
  'OLLAMA',
  'OPENROUTER',
  'GROQ',
  'CEREBRAS',
  'SAMBANOVA',
  'DEEPINFRA',
  'FIREWORKS',
  'TOGETHER',
  'MISTRAL',
  'MOONSHOT',
  'ZAI',
  'QWEN',
  'CLOUDFLARE',
  'VERCEL_AI_GATEWAY',
  'PERPLEXITY',
  'COHERE',
];

describe('AI analysis routes', () => {
  let server: Server;
  let base: string;
  let settings: FakeAiSettings;
  let throttle: FakeAiThrottle;
  let model: ReturnType<typeof vi.fn<CallModel>>;
  let offered: ReturnType<typeof vi.fn<IsModelOffered>>;
  let analyst: AlertAnalyst;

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
    throttle = new FakeAiThrottle();
    const analyses = new FakeAiAnalyses();
    model = vi.fn<CallModel>().mockResolvedValue({ content: GOOD_REPLY });
    analyst = new AlertAnalyst({
      settings,
      throttle,
      analyses,
      alerts: new FakeAiAlerts(),
      callModel: model,
    });
    offered = vi.fn<IsModelOffered>().mockResolvedValue(true);
    const runtime: AiAlertsRuntime = {
      settings,
      throttle,
      analyses,
      analyst,
      isModelOffered: offered,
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
          response.end(JSON.stringify(result?.body ?? { unknownRoute: true }));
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
  ])('%s %s is for admins only', async (method, path) => {
    expect((await call(method, path, undefined, null)).status).toBe(401);
    expect((await call(method, path, undefined, bearer(UserRole.USER))).status).toBe(403);
  });

  it.each([
    ['an admin', bearer()],
    ['nobody', null],
  ])('has no route that runs the model, whoever asks: %s', async (_name, authorization) => {
    settings.value = ENABLED;
    const analyse = vi.spyOn(analyst, 'analyse');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(await call(method, `ai/analyses/${ALERT_ID}`, {}, authorization)).toEqual({
        status: 404,
        body: { unknownRoute: true },
      });
    }
    expect(analyse).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
    expect(throttle.taken).toHaveLength(0);
  });

  it('no read or settings change runs the model either', async () => {
    settings.value = ENABLED;
    await call('GET', 'ai');
    await call('GET', `ai/analyses/${ALERT_ID}`);
    await call('POST', 'ai/settings', SETTINGS);
    expect(model).not.toHaveBeenCalled();
  });

  it('shows the settings, every provider and the fixed limits', async () => {
    await throttle.take(new Date());
    expect((await call('GET', 'ai')).body).toEqual({
      settings: {
        enabled: false,
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        updatedAt: '2026-12-11T00:00:00.000Z',
        updatedByUserId: 'admin-1',
      },
      providers: PROVIDERS,
      limits: { callsLastHour: 1, maxCallsPerHour: 30, maxCallsPerMinute: 3 },
      analyses: [],
    });
  });

  it('saves the switch and ignores anything that tries to raise a limit', async () => {
    const saved = await call('POST', 'ai/settings', {
      ...SETTINGS,
      maxCallsPerHour: 9_999,
      maxCallsPerMinute: 9_999,
      dailyCapUsd: 20,
    });
    expect(saved.body).toMatchObject({
      settings: { enabled: true, updatedByUserId: 'user-1' },
      limits: { maxCallsPerHour: 30, maxCallsPerMinute: 3 },
    });
    expect(Object.keys(settings.value).sort()).toEqual([
      'enabled',
      'enabledAt',
      'model',
      'provider',
      'updatedAt',
      'updatedByUserId',
    ]);
  });

  it.each(PROVIDERS)('accepts %s', async (provider) => {
    expect((await call('POST', 'ai/settings', { ...SETTINGS, provider })).status).toBe(200);
    expect(settings.value.provider).toBe(provider);
  });

  it.each([
    'gpt-5.4-mini',
    'models/gemini-3.1-flash-lite',
    'meta-llama/llama-3.3-70b-instruct:free',
    '@cf/meta/llama-3.1-8b-instruct',
    'accounts/fireworks/models/llama-v3p1-8b-instruct',
    'gpt-oss:120b',
  ])('accepts the model id %s', async (id) => {
    expect((await call('POST', 'ai/settings', { ...SETTINGS, model: id })).status).toBe(200);
  });

  it.each([
    { ...SETTINGS, provider: 'EVIL' },
    { ...SETTINGS, provider: 'AWS_BEDROCK' },
    { ...SETTINGS, provider: 'LLAMACPP' },
    { ...SETTINGS, provider: 'CUSTOM_OPENAI_COMPATIBLE' },
    { ...SETTINGS, model: 'x y; rm' },
    { ...SETTINGS, model: 'a/../b' },
    { ...SETTINGS, model: '../secrets' },
    { ...SETTINGS, model: '/leading' },
    { ...SETTINGS, model: 'line\nbreak' },
    { ...SETTINGS, model: 'trailing\n' },
    { ...SETTINGS, model: 'a'.repeat(129) },
    { ...SETTINGS, model: '' },
    { ...SETTINGS, model: 7 },
    { ...SETTINGS, enabled: 'yes' },
    null,
  ])('refuses bad settings %#', async (body) => {
    expect((await call('POST', 'ai/settings', body)).status).toBe(400);
    expect(settings.value.enabled).toBe(false);
  });

  // rules/71: the shape of {provider, model} proves nothing; the catalogue is asked.
  describe('the model choice is checked against the catalogue', () => {
    const CHANGED = { enabled: true, provider: 'OPENAI', model: 'gpt-made-up' };

    it('saves a model the catalogue offers', async () => {
      expect((await call('POST', 'ai/settings', CHANGED)).status).toBe(200);
      expect(offered).toHaveBeenCalledWith({ provider: 'OPENAI', model: 'gpt-made-up' });
      expect(settings.value).toMatchObject(CHANGED);
    });

    it.each([
      [false, 400, 'AI_MODEL_UNKNOWN'],
      [null, 503, 'AI_CATALOG_UNAVAILABLE'],
    ])('refuses a new model when the catalogue says %s', async (answer, status, errorCode) => {
      offered.mockResolvedValue(answer);
      expect(await call('POST', 'ai/settings', CHANGED)).toEqual({ status, body: { errorCode } });
      expect(settings.value).toMatchObject({ enabled: false, provider: 'GEMINI' });
    });

    it('treats the same id under another provider as a new choice', async () => {
      offered.mockResolvedValue(false);
      const moved = { ...SETTINGS, provider: 'OPENAI' };
      expect((await call('POST', 'ai/settings', moved)).status).toBe(400);
    });

    it.each(['gemini-3.1-flash-lite', 'models/gemini-3.1-flash-lite'])(
      'never asks about the stored model, so %s can be switched on during an outage',
      async (id) => {
        offered.mockResolvedValue(null);
        expect((await call('POST', 'ai/settings', { ...SETTINGS, model: id })).status).toBe(200);
        expect(offered).not.toHaveBeenCalled();
        expect(settings.value.enabled).toBe(true);
      },
    );

    it.each([false, null])('always switches off, also when the answer is %s', async (answer) => {
      settings.value = ENABLED;
      offered.mockResolvedValue(answer);
      expect((await call('POST', 'ai/settings', { ...CHANGED, enabled: false })).status).toBe(200);
      // Off, with the old choice kept: an unchecked one is never stored.
      expect(settings.value).toMatchObject({
        enabled: false,
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
      });
      expect((await call('POST', 'ai/settings', CHANGED)).status).toBeGreaterThanOrEqual(400);
    });

    it('stores a checked new model while switched off', async () => {
      await call('POST', 'ai/settings', { ...CHANGED, enabled: false });
      expect(settings.value).toMatchObject({ enabled: false, model: 'gpt-made-up' });
    });

    it('asks nothing for someone who is not an admin', async () => {
      await call('POST', 'ai/settings', CHANGED, bearer(UserRole.USER));
      expect(offered).not.toHaveBeenCalled();
    });
  });

  it('reads one stored analysis without any cost', async () => {
    settings.value = ENABLED;
    await analyst.analyse(ALERT_ID);
    const read = await call('GET', `ai/analyses/${ALERT_ID}`);
    expect(read.body['enabled']).toBe(true);
    expect(Object.keys(read.body['analysis'] as object).sort()).toEqual([
      'alertId',
      'automatic',
      'createdAt',
      'failure',
      'model',
      'status',
      'verdict',
    ]);
    expect(read.body['analysis']).toMatchObject({ automatic: true, status: 'done' });
    expect((await call('GET', 'ai/analyses/unknown-alert')).body).toEqual({
      enabled: true,
      analysis: null,
    });
  });
});
