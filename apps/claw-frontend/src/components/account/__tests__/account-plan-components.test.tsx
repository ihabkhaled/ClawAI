import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AllowedModelsList } from '@/components/account/allowed-models-list';
import { PlanCard } from '@/components/account/plan-card';
import { PlanFeatureGates } from '@/components/account/plan-feature-gates';
import { UsageMeter } from '@/components/account/usage-meter';
import { PlanModelAccessMode } from '@/enums/plan-model-access-mode.enum';
import { TrialStatus } from '@/enums/trial-status.enum';
import type {
  EntitlementFeatureGates,
  EntitlementPlan,
  EntitlementQuota,
  PlanModelAccessView,
} from '@/types';

const t = (key: string, params?: Record<string, string | number>): string =>
  params?.value === undefined ? key : `${key}:${String(params.value)}`;

const gates: EntitlementFeatureGates = {
  allowCompareMode: true,
  allowJudgeMode: false,
  allowResearchMode: false,
  allowCriticReview: false,
  allowWorkspaces: true,
  allowMemory: false,
  allowContextPacks: true,
  allowConsensusMode: true,
  allowEscalationChain: false,
  allowRepairLab: false,
  allowTaskDecomposer: true,
  allowBestOfN: true,
  allowVerifier: false,
  allowPipelineLab: false,
  allowCostEnsemble: false,
  allowRolePack: false,
  allowImageGeneration: false,
  allowHelperVision: false,
  allowTextToSpeech: false,
  allowPlugins: true,
};

describe('UsageMeter', () => {
  it('renders the unlimited state when quota.unlimited is true', () => {
    const quota: EntitlementQuota = {
      dailyLimit: 0,
      used: 0,
      remaining: 0,
      unlimited: true,
      adminBypass: true,
    };
    render(<UsageMeter locale="en" quota={quota} t={t} />);
    expect(screen.getByText('userUsage.adminBypass')).toBeInTheDocument();
    expect(screen.getByText('userUsage.adminBypassHint')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('renders a progress meter for a bounded quota', () => {
    const quota: EntitlementQuota = {
      dailyLimit: 1000,
      used: 250,
      remaining: 750,
      unlimited: false,
      adminBypass: false,
    };
    render(<UsageMeter locale="en" quota={quota} t={t} />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });
});

describe('PlanFeatureGates', () => {
  it('renders a row per feature gate', () => {
    render(<PlanFeatureGates featureGates={gates} t={t} />);
    expect(screen.getByText('adminPlans.gate.allowCompareMode')).toBeInTheDocument();
    expect(screen.getByText('adminPlans.gate.allowMemory')).toBeInTheDocument();
  });
});

describe('PlanCard', () => {
  it('renders the plan name, slug and feature gates', () => {
    const plan: EntitlementPlan = {
      id: 'pl1',
      slug: 'pro',
      name: 'Pro',
      isTrial: false,
      trialEndsAt: null,
      isTrialExpired: false,
      featureGates: gates,
      limits: {
        dailyTokens: 10_000,
        weeklyTokens: 50_000,
        monthlyTokens: 200_000,
        chatsPerDay: 20,
        messagesPerDay: 250,
        workspaceConnections: 5,
        contextPacks: 10,
        memoryItems: 10,
      },
    };
    render(
      <PlanCard
        locale="en"
        plan={plan}
        trial={{ status: TrialStatus.HIDDEN }}
        featureRows={[]}
        t={t}
      />,
    );
    expect(screen.queryByTestId('plan-trial-days')).not.toBeInTheDocument();
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.getByText('pro')).toBeInTheDocument();
    expect(screen.getByText('userPlan.featuresIncluded')).toBeInTheDocument();
    expect(screen.getByText('userPlan.planLimits')).toBeInTheDocument();
    expect(screen.getByText('10,000')).toBeInTheDocument();
    expect(screen.getByText('200,000')).toBeInTheDocument();
    expect(screen.getByText('250')).toBeInTheDocument();
    expect(screen.getAllByText('5')).toHaveLength(1);
    expect(screen.getAllByText('10')).toHaveLength(2);
    expect(screen.getByText('adminPlans.gate.allowConsensusMode')).toBeInTheDocument();
    expect(screen.getByText('adminPlans.gate.allowRolePack')).toBeInTheDocument();
  });
});

describe('PlanCard trial days', () => {
  const trialPlan = {
    id: 'p1',
    slug: 'free',
    name: 'Free',
    isTrial: true,
    trialEndsAt: '2027-01-01T00:00:00.000Z',
    isTrialExpired: false,
    featureGates: gates,
    limits: {
      dailyTokens: 1,
      weeklyTokens: null,
      monthlyTokens: null,
      chatsPerDay: null,
      messagesPerDay: null,
      workspaceConnections: null,
      contextPacks: null,
      memoryItems: null,
    },
  } satisfies EntitlementPlan;
  const tp = (key: string, params?: Record<string, string | number>): string =>
    params?.days === undefined ? key : `${key}:${String(params.days)}`;
  const banner = (status: TrialStatus.ACTIVE | TrialStatus.EXPIRED, daysRemaining: number) => ({
    status,
    title: '',
    body: '',
    upgradeLabel: '',
    upgradeHref: '/billing',
    daysRemaining,
  });

  it('shows the days left on a running trial, whatever its length', () => {
    render(
      <PlanCard
        locale="en"
        plan={trialPlan}
        trial={banner(TrialStatus.ACTIVE, 87)}
        featureRows={[]}
        t={tp}
      />,
    );
    expect(screen.getByTestId('plan-trial-days')).toHaveTextContent('userPlan.trialDaysLeft:87');
  });

  it('says the trial has ended once it has', () => {
    render(
      <PlanCard
        locale="en"
        plan={trialPlan}
        trial={banner(TrialStatus.EXPIRED, 0)}
        featureRows={[]}
        t={tp}
      />,
    );
    expect(screen.getByTestId('plan-trial-days')).toHaveTextContent('userPlan.trialEnded');
  });
});

describe('AllowedModelsList', () => {
  it('renders the all-allowed fallback when the list is empty', () => {
    render(<AllowedModelsList locale="en" models={[]} t={t} />);
    expect(screen.getByText('userPlan.allModelsAllowed')).toBeInTheDocument();
  });

  it('names the model classes of a plan limited to some, never "all models"', () => {
    render(
      <AllowedModelsList
        locale="en"
        models={[]}
        accessMode={PlanModelAccessMode.ALLOW_COST_CLASSES}
        costClasses={['FREE', 'CHEAP']}
        t={t}
      />,
    );
    expect(screen.getByText('userPlan.modelClassesIncluded')).toBeInTheDocument();
    expect(screen.getByText('adminPlans.modelAccess.costClass.CHEAP')).toBeInTheDocument();
    expect(screen.queryByText('userPlan.allModelsAllowed')).toBeNull();
  });

  it.each([
    [PlanModelAccessMode.DENY_ALL, []],
    [PlanModelAccessMode.ALLOW_LIST, []],
    [PlanModelAccessMode.ALLOW_COST_CLASSES, []],
    [PlanModelAccessMode.ALLOW_ALL, ['*']],
  ])('says none for %s when nothing is granted', (accessMode, hiddenModels) => {
    render(
      <AllowedModelsList
        locale="en"
        models={[]}
        accessMode={accessMode}
        hiddenModels={hiddenModels}
        t={t}
      />,
    );
    expect(screen.getByText('marketing.pricing.modelAccessNone')).toBeInTheDocument();
  });

  it('says some models are left out when the plan hides a few', () => {
    render(
      <AllowedModelsList
        locale="en"
        models={[]}
        accessMode={PlanModelAccessMode.ALLOW_ALL}
        hiddenModels={['OPENAI:big']}
        t={t}
      />,
    );
    expect(screen.getByText('userPlan.someModelsNotIncluded')).toBeInTheDocument();
    expect(screen.queryByText('userPlan.allModelsAllowed')).toBeNull();
  });

  it('renders badges and override for a model entry', () => {
    const models: PlanModelAccessView[] = [
      {
        provider: 'openai',
        model: 'gpt-4o',
        isAllowed: true,
        allowAsPrimary: true,
        allowAsFallback: true,
        allowAsJudge: false,
        allowInCompare: true,
        dailyTokenLimitOverride: 5000,
      },
    ];
    render(<AllowedModelsList locale="en" models={models} t={t} />);
    expect(screen.getByText('gpt-4o')).toBeInTheDocument();
    expect(screen.getByText('userPlan.modelPrimary')).toBeInTheDocument();
    expect(screen.getByText('userPlan.modelCompare')).toBeInTheDocument();
    expect(screen.getByText('userPlan.modelOverride')).toBeInTheDocument();
  });

  it('omits optional badges when flags are off and override is null', () => {
    const models: PlanModelAccessView[] = [
      {
        provider: 'ollama',
        model: 'gemma3:4b',
        isAllowed: true,
        allowAsPrimary: false,
        allowAsFallback: true,
        allowAsJudge: false,
        allowInCompare: false,
        dailyTokenLimitOverride: null,
      },
    ];
    render(<AllowedModelsList locale="en" models={models} t={t} />);
    expect(screen.queryByText('userPlan.modelPrimary')).not.toBeInTheDocument();
    expect(screen.queryByText('userPlan.modelCompare')).not.toBeInTheDocument();
    expect(screen.queryByText('userPlan.modelOverride')).not.toBeInTheDocument();
  });
});
