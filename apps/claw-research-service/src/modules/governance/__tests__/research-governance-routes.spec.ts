import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { MetricsController } from '../../metrics/controllers/metrics.controller';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { defaultLevelBudgets } from '../utilities/governance-settings.utility';
import { LEVEL_PAGES_MAX } from '../constants/research-governance.constants';
import { ResearchGovernanceController } from '../controllers/research-governance.controller';
import { ResearchCostReportService } from '../services/research-cost-report.service';
import { ResearchGovernanceSettingsService } from '../services/research-governance-settings.service';
import { ResearchProviderHealthReportService } from '../services/research-provider-health-report.service';

/**
 * The research governance admin routes through a real HTTP app: the roles guard,
 * the permission guard, the pipes and the exception filter. The services are
 * fakes, so a refused request is proven to read and change nothing.
 */

const adapter = { getEntitlements: vi.fn() };
const settings = { view: vi.fn(), update: vi.fn(), savePlan: vi.fn(), removePlan: vi.fn() };
const costs = { report: vi.fn() };
const health = { report: vi.fn() };

/** Stands in for the JWT guard: `Bearer ADMIN` or `Bearer USER` picks the role. */
class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    const role = request.headers['authorization']?.slice('Bearer '.length);
    if (role !== undefined) {
      request.user = { id: 'admin-1', role };
    }
    return true;
  }
}

@Module({
  controllers: [ResearchGovernanceController, MetricsController],
  providers: [
    { provide: ResearchGovernanceSettingsService, useValue: settings },
    { provide: ResearchCostReportService, useValue: costs },
    { provide: ResearchProviderHealthReportService, useValue: health },
    ResearchMetricsService,
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    Reflector,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class GovernanceTestModule {}

const entitlements = (permissions: Permission[], isAdmin = false) => ({
  userId: 'admin-1',
  isAdmin,
  permissions,
  plan: null,
});

const ROUTES: ReadonlyArray<{ method: string; path: string; body?: unknown }> = [
  { method: 'GET', path: '/research/governance' },
  { method: 'PATCH', path: '/research/governance', body: { level5Enabled: true } },
  {
    method: 'PUT',
    path: '/research/governance/plans/pro',
    body: { maxDepth: 5, monthlyDeepRuns: 100, monthlyBudgetMicroUsd: null },
  },
  { method: 'DELETE', path: '/research/governance/plans/pro' },
  { method: 'GET', path: '/research/governance/costs' },
  { method: 'GET', path: '/research/governance/provider-health' },
];

describe('research governance admin routes', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [GovernanceTestModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    adapter.getEntitlements.mockResolvedValue(
      entitlements([Permission.RESEARCH_PROVIDERS_MANAGE], true),
    );
    for (const mock of [...Object.values(settings), costs.report, health.report]) {
      mock.mockResolvedValue({});
    }
  });

  const call = (method: string, path: string, role: string | null, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(role === null ? {} : { authorization: `Bearer ${role}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const expectNothingTouched = (): void => {
    for (const mock of [...Object.values(settings), costs.report, health.report]) {
      expect(mock).not.toHaveBeenCalled();
    }
  };

  it.each(ROUTES)('refuses $method $path to a normal user', async ({ method, path, body }) => {
    adapter.getEntitlements.mockResolvedValue(entitlements([Permission.RESEARCH_USE]));

    const response = await call(method, path, 'USER', body);

    expect(response.status).toBe(403);
    expectNothingTouched();
  });

  it.each(ROUTES)('refuses $method $path with no user', async ({ method, path, body }) => {
    const response = await call(method, path, null, body);

    expect([401, 403]).toContain(response.status);
    expectNothingTouched();
  });

  it.each(ROUTES)('serves $method $path to an admin', async ({ method, path, body }) => {
    const response = await call(method, path, 'ADMIN', body);

    expect(response.status).toBe(200);
  });

  it.each([
    ['a fallback cap above 3', { fallbackMaxDepth: 4 }],
    ['an unknown field', { level5Enabled: true, monthlyBudget: 1 }],
    ['five depth rows', { levelBudgets: Array(5).fill({ queries: 1, pages: 8 }) }],
    ['a depth row over the ceiling', { levelBudgets: Array(6).fill({ queries: 1000, pages: 8 }) }],
    ['fewer pages than today', { levelBudgets: Array(6).fill({ queries: 1, pages: 1 }) }],
    [
      'a deeper level with less than a shallower one',
      { levelBudgets: [6, 5, 4, 3, 2, 1].map((queries) => ({ queries, pages: 8 })) },
    ],
    [
      'a negative price',
      { unitCosts: { search: {}, platformCall: -1, pageFetch: 0, pageExtract: 0 } },
    ],
    [
      'a price for a provider that does not exist',
      { unitCosts: { search: { NOPE: 1 }, platformCall: 0, pageFetch: 0, pageExtract: 0 } },
    ],
  ])('refuses %s', async (_name, body) => {
    const response = await call('PATCH', '/research/governance', 'ADMIN', body);

    expect(response.status).toBe(400);
    expect(settings.update).not.toHaveBeenCalled();
  });

  it.each([
    ['a plan depth of 6', 'pro', { maxDepth: 6, monthlyDeepRuns: 1, monthlyBudgetMicroUsd: null }],
    ['a plan depth of 0', 'pro', { maxDepth: 0, monthlyDeepRuns: 1, monthlyBudgetMicroUsd: null }],
    [
      'negative deep runs',
      'pro',
      { maxDepth: 4, monthlyDeepRuns: -1, monthlyBudgetMicroUsd: null },
    ],
    [
      'a plan name that is not a slug',
      '%27%3B%20drop',
      { maxDepth: 4, monthlyDeepRuns: 1, monthlyBudgetMicroUsd: null },
    ],
  ])('refuses %s', async (_name, slug, body) => {
    const response = await call('PUT', `/research/governance/plans/${slug}`, 'ADMIN', body);

    expect(response.status).toBe(400);
    expect(settings.savePlan).not.toHaveBeenCalled();
  });

  it('accepts saving the built-in depth table unchanged', async () => {
    const response = await call('PATCH', '/research/governance', 'ADMIN', {
      levelBudgets: defaultLevelBudgets(),
    });

    expect(response.status).toBe(200);
    expect(settings.update).toHaveBeenCalled();
  });

  it('refuses a depth row with one page over the registry bound', async () => {
    const rows = defaultLevelBudgets().map((row, index) =>
      index === 5 ? { ...row, pages: LEVEL_PAGES_MAX + 1 } : row,
    );

    const response = await call('PATCH', '/research/governance', 'ADMIN', { levelBudgets: rows });

    expect(response.status).toBe(400);
    expect(settings.update).not.toHaveBeenCalled();
  });

  it.each(['days=0', 'days=100000', 'limit=100000', 'groupBy=email', 'extra=1'])(
    'refuses the cost query %s',
    async (query) => {
      const response = await call('GET', `/research/governance/costs?${query}`, 'ADMIN');

      expect(response.status).toBe(400);
      expect(costs.report).not.toHaveBeenCalled();
    },
  );

  it('serves the metrics scrape with no user, in the Prometheus text format', async () => {
    const response = await call('GET', '/metrics', null);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toContain('# TYPE claw_research_runs_total counter');
  });
});
