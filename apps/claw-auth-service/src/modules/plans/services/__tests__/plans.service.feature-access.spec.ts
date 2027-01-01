// The admin plan API for the three feature states and the monthly Thread allowance (ADR-242):
// what is stored, what is read back, and the audit line each change leaves.
import { type Mock, vi } from 'vitest';
import { type RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { PlansService } from '../plans.service';
import { type PlansRepository } from '../../repositories/plans.repository';
import { type ExposedModelClient } from '../../clients/exposed-model.client';

const planRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'plan-x',
  slug: 'x',
  name: 'X',
  currency: 'USD',
  isTrial: false,
  trialDurationDays: null,
  liveVideosAccess: 'ENABLED',
  highlightsAccess: 'ENABLED',
  threadGenerationAccess: 'ENABLED',
  maxThreadGenerationsPerMonth: null,
  maxThreadGenerationsLifetime: null,
  modelAccess: [],
  allowedCostClasses: [],
  ...overrides,
});

describe('PlansService feature access', () => {
  let repo: Record<'findBySlug' | 'create' | 'update' | 'findById', Mock>;
  let audit: Mock;
  let service: PlansService;

  const auditEntries = (): Record<string, unknown>[] =>
    audit.mock.calls
      .map(([entry]) => entry as Record<string, unknown>)
      .filter((entry) => entry['action'] === 'plan_feature_access_changed');

  beforeEach(() => {
    audit = vi.spyOn(StructuredLogger.prototype, 'logAction').mockImplementation(() => {});
    repo = {
      findBySlug: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      update: vi.fn(),
      findById: vi.fn(),
    };
    service = new PlansService(
      repo as unknown as PlansRepository,
      { findExposed: vi.fn() } as unknown as ExposedModelClient,
      { publish: vi.fn(async () => {}) } as unknown as RabbitMQService,
      { publishShares: vi.fn() } as never,
      {} as never,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the three states and the Thread allowance back', async () => {
    repo.findById.mockResolvedValue(
      planRow({
        liveVideosAccess: 'LOCKED',
        highlightsAccess: 'HIDDEN',
        maxThreadGenerationsPerMonth: 5,
        maxThreadGenerationsLifetime: 1,
      }),
    );

    await expect(service.getPlan('plan-x')).resolves.toMatchObject({
      featureAccess: { LIVE_VIDEOS: 'LOCKED', HIGHLIGHTS: 'HIDDEN', THREAD_GENERATION: 'ENABLED' },
      maxThreadGenerationsPerMonth: 5,
      maxThreadGenerationsLifetime: 1,
    });
  });

  it('lets an administrator edit the lifetime cap, and records it', async () => {
    repo.findById.mockResolvedValue(planRow({ maxThreadGenerationsLifetime: 1 }));
    repo.update.mockResolvedValue(planRow({ maxThreadGenerationsPerMonth: 1 }));

    await service.updatePlan(
      'plan-x',
      { maxThreadGenerationsLifetime: null, maxThreadGenerationsPerMonth: 1 },
      'a1',
    );

    expect(repo.update).toHaveBeenCalledWith('plan-x', {
      maxThreadGenerationsLifetime: null,
      maxThreadGenerationsPerMonth: 1,
    });
    expect(auditEntries()[0]).toMatchObject({
      metadata: {
        before: { maxThreadGenerationsLifetime: 1 },
        after: { maxThreadGenerationsLifetime: null },
      },
    });
  });

  it('writes only the states an update names, as their columns', async () => {
    repo.findById.mockResolvedValue(planRow());
    repo.update.mockResolvedValue(planRow({ highlightsAccess: 'LOCKED' }));

    await service.updatePlan('plan-x', { featureAccess: { HIGHLIGHTS: 'LOCKED' } } as never, 'a1');

    expect(repo.update).toHaveBeenCalledWith('plan-x', { highlightsAccess: 'LOCKED' });
  });

  it('keeps null (unlimited) and 0 (none) distinct for the Thread allowance', async () => {
    repo.findById.mockResolvedValue(planRow({ maxThreadGenerationsPerMonth: 5 }));
    repo.update.mockResolvedValue(planRow());

    await service.updatePlan('plan-x', { maxThreadGenerationsPerMonth: null }, 'a1');
    await service.updatePlan('plan-x', { maxThreadGenerationsPerMonth: 0 }, 'a1');

    expect(repo.update).toHaveBeenNthCalledWith(1, 'plan-x', {
      maxThreadGenerationsPerMonth: null,
    });
    expect(repo.update).toHaveBeenNthCalledWith(2, 'plan-x', { maxThreadGenerationsPerMonth: 0 });
  });

  it('creates a plan with the chosen states', async () => {
    repo.create.mockResolvedValue(planRow({ liveVideosAccess: 'HIDDEN' }));

    await service.createPlan(
      {
        name: 'X',
        slug: 'x',
        dailyTokenQuota: 1,
        featureAccess: { LIVE_VIDEOS: 'HIDDEN' },
      } as never,
      'a1',
    );

    expect(repo.create).toHaveBeenCalledWith({
      name: 'X',
      slug: 'x',
      dailyTokenQuota: 1,
      liveVideosAccess: 'HIDDEN',
    });
    expect(auditEntries()).toHaveLength(1);
  });

  it('records who changed what, before and after', async () => {
    repo.findById.mockResolvedValue(planRow({ maxThreadGenerationsPerMonth: 5 }));
    repo.update.mockResolvedValue(
      planRow({ threadGenerationAccess: 'LOCKED', maxThreadGenerationsPerMonth: 9 }),
    );

    await service.updatePlan(
      'plan-x',
      { featureAccess: { THREAD_GENERATION: 'LOCKED' }, maxThreadGenerationsPerMonth: 9 } as never,
      'admin-7',
    );

    expect(auditEntries()).toEqual([
      expect.objectContaining({
        metadata: {
          planId: 'plan-x',
          actorId: 'admin-7',
          before: {
            featureAccess: {
              LIVE_VIDEOS: 'ENABLED',
              HIGHLIGHTS: 'ENABLED',
              THREAD_GENERATION: 'ENABLED',
            },
            maxThreadGenerationsPerMonth: 5,
            maxThreadGenerationsLifetime: null,
          },
          after: {
            featureAccess: {
              LIVE_VIDEOS: 'ENABLED',
              HIGHLIGHTS: 'ENABLED',
              THREAD_GENERATION: 'LOCKED',
            },
            maxThreadGenerationsPerMonth: 9,
            maxThreadGenerationsLifetime: null,
          },
        },
      }),
    ]);
  });

  it('writes no audit line when nothing about feature access changed', async () => {
    repo.findById.mockResolvedValue(planRow());
    repo.update.mockResolvedValue(planRow({ name: 'Renamed' }));

    await service.updatePlan('plan-x', { name: 'Renamed' }, 'a1');
    await service.updatePlan('plan-x', { featureAccess: { HIGHLIGHTS: 'ENABLED' } } as never, 'a1');

    expect(auditEntries()).toEqual([]);
  });
});
