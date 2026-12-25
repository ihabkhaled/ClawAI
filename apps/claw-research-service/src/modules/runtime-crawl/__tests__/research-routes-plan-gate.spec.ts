import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { DirectResearchMoneyService } from '../../governance/services/direct-research-money.service';
import { FetchController } from '../../fetch/controllers/fetch.controller';
import { FetchInternalController } from '../../fetch/controllers/fetch-internal.controller';
import { FetchService } from '../../fetch/services/fetch.service';
import { ResearchInternalController } from '../../research/controllers/research-internal.controller';
import { ResearchManager } from '../../research/managers/research.manager';
import { SearchController } from '../../search/controllers/search.controller';
import { SearchExecutionService } from '../../search/services/search-execution.service';

/**
 * The routes a runtime client (the coding agent) calls with only a user token,
 * through a real HTTP app: the global PermissionGuard, the route's own guards,
 * the pipes and the exception filter. The services behind them are fakes, so a
 * refused request is proven to spend nothing.
 */

const SERVICE_TOKEN = 'unit-test-service-token';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'unit-test-service-token' }) },
}));

const adapter = { getEntitlements: vi.fn() };
const search = { execute: vi.fn(), listRuns: vi.fn(), getRun: vi.fn() };
const fetcher = {
  fetchPage: vi.fn(),
  fetchPageForTool: vi.fn(),
  listJobs: vi.fn(),
  getJob: vi.fn(),
};
const manager = { run: vi.fn() };
const money = { run: vi.fn((_userId: string, work: () => Promise<unknown>) => work()) };

/** Stands in for the JWT guard: any bearer token is the user `u1`. */
class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    if (request.headers['authorization']?.startsWith('Bearer ') === true) {
      request.user = { id: 'u1', role: 'USER' };
    }
    return true;
  }
}

@Module({
  controllers: [
    SearchController,
    FetchController,
    FetchInternalController,
    ResearchInternalController,
  ],
  providers: [
    { provide: SearchExecutionService, useValue: search },
    { provide: FetchService, useValue: fetcher },
    { provide: ResearchManager, useValue: manager },
    { provide: DirectResearchMoneyService, useValue: money },
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    Reflector,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class GateTestModule {}

function plan(allowResearchMode: boolean, permissions: Permission[] = [Permission.RESEARCH_USE]) {
  return {
    userId: 'u1',
    isAdmin: false,
    permissions,
    hasPaygCredit: false,
    plan: { featureGates: { allowResearchMode } },
  };
}

const USER_ROUTES = [
  { path: '/research/search', body: { query: 'claw' } },
  { path: '/research/fetch', body: { url: 'https://example.com/a' } },
];

describe('user research routes and the plan research gate', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [GateTestModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    search.execute.mockResolvedValue({ runId: 'r1', results: [] });
    fetcher.fetchPage.mockResolvedValue({ url: 'https://example.com/a' });
    fetcher.fetchPageForTool.mockResolvedValue({ url: 'https://example.com/a' });
    manager.run.mockResolvedValue({ id: 'run-1' });
  });

  async function post(path: string, body: unknown, authorization: string): Promise<Response> {
    return fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization },
      body: JSON.stringify(body),
    });
  }

  function expectNothingSpent(): void {
    expect(search.execute).not.toHaveBeenCalled();
    expect(fetcher.fetchPage).not.toHaveBeenCalled();
  }

  it.each(USER_ROUTES)(
    'refuses $path for a plan without research, spending nothing',
    async ({ path, body }) => {
      adapter.getEntitlements.mockResolvedValue(plan(false));
      const response = await post(path, body, 'Bearer t');
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'PLAN_FEATURE_DISABLED' });
      expectNothingSpent();
    },
  );

  it.each(USER_ROUTES)('refuses $path before the body is read', async ({ path }) => {
    adapter.getEntitlements.mockResolvedValue(plan(false));
    const response = await post(path, { nonsense: true }, 'Bearer t');
    expect(response.status).toBe(403);
    expectNothingSpent();
  });

  it.each(USER_ROUTES)('serves $path for a plan with research', async ({ path, body }) => {
    adapter.getEntitlements.mockResolvedValue(plan(true));
    const response = await post(path, body, 'Bearer t');
    expect(response.status).toBe(200);
    expect(search.execute.mock.calls.length + fetcher.fetchPage.mock.calls.length).toBe(1);
  });

  it.each(USER_ROUTES)('still demands RESEARCH_USE on $path', async ({ path, body }) => {
    adapter.getEntitlements.mockResolvedValue(plan(true, []));
    const response = await post(path, body, 'Bearer t');
    expect(response.status).toBe(403);
    expectNothingSpent();
  });

  it.each(USER_ROUTES)(
    'fails closed on $path when the plan cannot be read',
    async ({ path, body }) => {
      adapter.getEntitlements
        .mockResolvedValueOnce(plan(true))
        .mockRejectedValue(new Error('auth down'));
      const response = await post(path, body, 'Bearer t');
      expect(response.status).toBe(503);
      expectNothingSpent();
    },
  );

  it.each([
    {
      path: '/internal/research/fetch',
      body: { userId: 'u1', url: 'https://example.com/a' },
    },
    {
      path: '/internal/research/runs',
      body: { userId: 'u1', intent: 'claw', workflow: 'SEARCH_ONLY' },
    },
  ])('keeps $path working on the service token alone', async ({ path, body }) => {
    adapter.getEntitlements.mockResolvedValue(plan(false, []));
    const response = await post(path, body, `Service ${SERVICE_TOKEN}`);
    expect(response.status).toBe(200);
    expect(adapter.getEntitlements).not.toHaveBeenCalled();
  });

  it.each(['/internal/research/fetch', '/internal/research/runs'])(
    'refuses %s to a user token',
    async (path) => {
      const response = await post(path, {}, 'Bearer t');
      expect(response.status).toBe(401);
      expect(fetcher.fetchPageForTool).not.toHaveBeenCalled();
      expect(manager.run).not.toHaveBeenCalled();
    },
  );
});
