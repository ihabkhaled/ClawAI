import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import PlanPage from '@/app/(portal)/plan/page';
import { TrialStatus } from '@/enums/trial-status.enum';
import { creditPageFixture } from '@/test/fixtures/credit-page.fixture';
import type { UseEntitlementsResult, UserEntitlements } from '@/types';
import type { UseCreditPageReturn } from '@/types/credit-hook.types';
import type { PlanFeatureRow } from '@/types/feature-access.types';
import type { TrialStatusBannerView } from '@/types/trial-status.types';

const mockHook = vi.fn();

// The buy card has its own tests; the page tests do not provide a query client for it.
vi.mock('@/components/billing/deep-research-buy-card', () => ({ DeepResearchBuyCard: () => null }));

// The notice has its own tests; here only its place on the screen matters.
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));

vi.mock('@/hooks/plans/use-plan-page', () => ({
  usePlanPage: () => mockHook(),
}));

const sampleEntitlements = {
  userId: 'u1',
  role: 'VIEWER',
  isAdmin: false,
  permissions: [],
  plan: {
    id: 'pl1',
    slug: 'pro',
    name: 'Pro',
    limits: {
      dailyTokens: 1000,
      weeklyTokens: 5000,
      monthlyTokens: 20_000,
      chatsPerDay: 10,
    },
    featureGates: {
      allowCompareMode: true,
      allowJudgeMode: false,
      allowWorkspaces: true,
      allowMemory: true,
      allowContextPacks: false,
    },
  },
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 1000, used: 250, remaining: 750, unlimited: false },
} as unknown as UserEntitlements;

// /plan owns the primary "Add credit" action, so its controller hook composes
// useCreditPage alongside the entitlements query.
type HookShape = UseEntitlementsResult & {
  t: (key: string) => string;
  featureRows: PlanFeatureRow[];
  credit: UseCreditPageReturn;
  trial: TrialStatusBannerView;
};

function baseHook(overrides: Partial<HookShape> = {}): HookShape {
  return {
    t: (key: string) => key,
    entitlements: null,
    isLoading: false,
    isError: false,
    error: null,
    onRetry: vi.fn(),
    credit: creditPageFixture(),
    trial: { status: TrialStatus.HIDDEN },
    featureRows: [],
    ...overrides,
  };
}

describe('PlanPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says prices and limits are still being tuned', () => {
    mockHook.mockReturnValue(baseHook());
    render(<PlanPage />);
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  it('renders the loading state', () => {
    mockHook.mockReturnValue(baseHook({ isLoading: true }));
    render(<PlanPage />);
    expect(screen.getByText('userPlan.loading')).toBeInTheDocument();
  });

  it('renders the error state with message', () => {
    mockHook.mockReturnValue(baseHook({ isError: true, error: new Error('boom') }));
    render(<PlanPage />);
    expect(screen.getByText('boom')).toBeInTheDocument();
  });

  it('renders the empty state when entitlements are null', () => {
    mockHook.mockReturnValue(baseHook({ entitlements: null }));
    render(<PlanPage />);
    expect(screen.getByText('userPlan.empty')).toBeInTheDocument();
  });

  it('renders the plan card and allowed models when a plan is present', () => {
    mockHook.mockReturnValue(baseHook({ entitlements: sampleEntitlements }));
    render(<PlanPage />);
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.getByText('userPlan.allowedModels')).toBeInTheDocument();
  });

  it('shows the days left on a running trial', () => {
    mockHook.mockReturnValue(
      baseHook({
        entitlements: sampleEntitlements,
        t: (key: string) => key,
        trial: {
          status: TrialStatus.ACTIVE,
          title: '',
          body: '',
          upgradeLabel: '',
          upgradeHref: '/billing',
          daysRemaining: 41,
        },
      }),
    );
    render(<PlanPage />);
    expect(screen.getByTestId('plan-trial-days')).toHaveTextContent('userPlan.trialDaysLeft');
  });

  it('renders the no-plan card when the plan is null', () => {
    mockHook.mockReturnValue(
      baseHook({ entitlements: { ...sampleEntitlements, plan: null } as UserEntitlements }),
    );
    render(<PlanPage />);
    expect(screen.getByText('userPlan.noPlanTitle')).toBeInTheDocument();
  });
});
