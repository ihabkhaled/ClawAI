import { type Mocked, vi } from 'vitest';
import { CreditFallbackMode } from '../../../../generated/prisma';
import { PlanModelAccessMode, QuotaWindow, UserRole } from '@claw/shared-types';
import { EntitlementsService } from '../entitlements.service';
import { type AuthRepository } from '../../../auth/repositories/auth.repository';
import { type RolesService } from '../../../roles/services/roles.service';
import { type PlansRepository } from '../../../plans/repositories/plans.repository';
import { type CreditWalletService } from '../../../credit/services/credit-wallet.service';
import { type SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { type QuotaService } from '../../../quota/services/quota.service';
import { type PlanWithAccess } from '../../../plans/types/plans.types';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

// Verifies the documented PlanModelAccess contract: an EMPTY rows array means
// "no model restriction configured" — the frontend ModelSelector must therefore
// receive every connector model regardless of plan tier. This test pins the
// "empty = unrestricted" semantics so a future filter cannot silently regress
// the chat picker for Free/Pro users.
describe('EntitlementsService — PlanModelAccess "empty = unrestricted" contract', () => {
  let service: EntitlementsService;
  let authRepoMock: Mocked<Pick<AuthRepository, 'findUserById'>>;
  let rolesServiceMock: Mocked<Pick<RolesService, 'resolvePermissionsForUser'>>;
  let plansRepoMock: Mocked<
    Pick<
      PlansRepository,
      'findById' | 'findDefault' | 'findEffectiveForUser' | 'findActiveTrialState'
    >
  >;
  let quotaServiceMock: Mocked<Pick<QuotaService, 'getSnapshot' | 'isProviderCostReached'>>;
  let walletMock: Mocked<Pick<CreditWalletService, 'getBalances'>>;
  let settingsMock: Mocked<Pick<SystemSettingService, 'isEnabled' | 'get'>>;
  let tunables: ReturnType<typeof createSettingsReader>;

  const baseUser = {
    id: 'u1',
    email: 'a@b.test',
    username: 'alice',
    role: UserRole.USER,
    roleId: null,
    activePlanId: 'plan-free',
    status: 'ACTIVE',
    passwordHash: 'x',
    preferences: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>;

  const freePlanWithNoModelAccess: PlanWithAccess = {
    id: 'plan-free',
    name: 'Free',
    slug: 'free',
    description: null,
    priceMonthly: null,
    priceYearly: null,
    currency: 'USD',
    displayOrder: 0,
    isDefault: true,
    isTrial: true,
    trialDurationDays: 30,
    isActive: true,
    isPublic: true,
    dailyTokenQuota: 50000,
    monthlyTokenQuota: null,
    maxChatsPerDay: null,
    maxMessagesPerDay: null,
    maxWorkspaceConnections: null,
    maxContextPacks: null,
    maxMemoryItems: null,
    allowCompareMode: false,
    allowJudgeMode: false,
    allowResearchMode: false,
    allowCriticReview: false,
    allowWorkspaces: true,
    allowMemory: true,
    allowContextPacks: true,
    modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
    allowedCostClasses: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    modelAccess: [],
  } as unknown as PlanWithAccess;

  beforeEach(async () => {
    authRepoMock = { findUserById: vi.fn() };
    rolesServiceMock = { resolvePermissionsForUser: vi.fn() };
    plansRepoMock = {
      findById: vi.fn(),
      findDefault: vi.fn().mockResolvedValue(null),
      findEffectiveForUser: vi.fn(),
      findActiveTrialState: vi.fn().mockResolvedValue(null),
    };
    quotaServiceMock = {
      getSnapshot: vi.fn(),
      isProviderCostReached: vi.fn().mockResolvedValue(false),
    };
    walletMock = { getBalances: vi.fn() };
    settingsMock = {
      isEnabled: vi.fn().mockResolvedValue(true),
      get: vi.fn().mockResolvedValue(null),
    };

    tunables = await createLoadedSettingsReader();
    service = new EntitlementsService(
      authRepoMock as unknown as AuthRepository,
      rolesServiceMock as unknown as RolesService,
      plansRepoMock as unknown as PlansRepository,
      quotaServiceMock as unknown as QuotaService,
      walletMock as unknown as CreditWalletService,
      settingsMock as unknown as SystemSettingService,
      tunables,
      {
        accessFor: vi.fn().mockResolvedValue({ hiddenModels: [], creditUnlockedModels: [] }),
      } as never,
    );

    authRepoMock.findUserById.mockResolvedValue(baseUser);
    rolesServiceMock.resolvePermissionsForUser.mockResolvedValue([]);
    quotaServiceMock.getSnapshot.mockResolvedValue({
      dailyLimit: 50000,
      used: 0,
      remaining: 50000,
      windows: [],
    });
  });

  // ADR-122: the media gates ride the same featureGates payload every service
  // already reads. A trial resolves to the plan it trials, so it carries that
  // plan's media gates — there is no separate trial media policy.
  it('publishes a free trial plan with the media half locked and a 60 s video cap', async () => {
    const freeMedia = {
      ...freePlanWithNoModelAccess,
      allowImageGeneration: false,
      allowHelperVision: false,
      allowTextToSpeech: false,
      maxVideoSeconds: 60,
    };
    plansRepoMock.findEffectiveForUser.mockResolvedValue(freeMedia);

    const result = await service.getForUser('u1');

    expect(result.plan?.featureGates).toEqual(
      expect.objectContaining({
        allowImageGeneration: false,
        allowHelperVision: false,
        allowTextToSpeech: false,
      }),
    );
    expect(result.plan?.limits.maxVideoSeconds).toBe(60);
  });

  it('publishes a paid plan with every media gate open and a null (unlimited) cap as null', async () => {
    const paidMedia = {
      ...freePlanWithNoModelAccess,
      slug: 'pro',
      isTrial: false,
      allowImageGeneration: true,
      allowHelperVision: true,
      allowTextToSpeech: true,
      maxVideoSeconds: null,
    };
    plansRepoMock.findEffectiveForUser.mockResolvedValue(paidMedia);

    const result = await service.getForUser('u1');

    expect(result.plan?.featureGates).toEqual(
      expect.objectContaining({
        allowImageGeneration: true,
        allowHelperVision: true,
        allowTextToSpeech: true,
      }),
    );
    // null stays null — it must never be coalesced into 0 (disabled).
    expect(result.plan?.limits.maxVideoSeconds).toBeNull();
  });

  // chat-service fits an agent call to this; null (or a missing field) means no limit.
  it.each([64_000, null])('publishes maxInputTokensPerCall %s in the limits', async (limit) => {
    plansRepoMock.findEffectiveForUser.mockResolvedValue({
      ...freePlanWithNoModelAccess,
      maxInputTokensPerCall: limit,
    } as unknown as PlanWithAccess);

    const result = await service.getForUser('u1');

    expect(result.plan?.limits.maxInputTokensPerCall).toBe(limit);
  });

  // Plugins are on for every plan including Free; the two caps ride limits and keep
  // null (unlimited) and 0 (disabled) apart.
  it('publishes the Free plugin gate: on, 5 installs, 0 own MCP servers (disabled, not unlimited)', async () => {
    plansRepoMock.findEffectiveForUser.mockResolvedValue({
      ...freePlanWithNoModelAccess,
      allowPlugins: true,
      maxInstalledPlugins: 5,
      maxUserMcpServers: 0,
      maxPluginCallsPerDay: 20,
    });

    const result = await service.getForUser('u1');

    expect(result.plan?.featureGates).toEqual(expect.objectContaining({ allowPlugins: true }));
    expect(result.plan?.limits.maxInstalledPlugins).toBe(5);
    expect(result.plan?.limits.maxUserMcpServers).toBe(0);
    expect(result.plan?.limits.maxPluginCallsPerDay).toBe(20);
  });

  it('publishes null plugin caps as null (unlimited), never coalesced to 0', async () => {
    plansRepoMock.findEffectiveForUser.mockResolvedValue({
      ...freePlanWithNoModelAccess,
      slug: 'unlimited',
      isTrial: false,
      allowPlugins: true,
      maxInstalledPlugins: null,
      maxUserMcpServers: null,
      maxPluginCallsPerDay: null,
    });

    const result = await service.getForUser('u1');

    expect(result.plan?.limits.maxInstalledPlugins).toBeNull();
    expect(result.plan?.limits.maxUserMcpServers).toBeNull();
    expect(result.plan?.limits.maxPluginCallsPerDay).toBeNull();
  });

  it('publishes a plan an administrator switched the module off for as allowPlugins false', async () => {
    plansRepoMock.findEffectiveForUser.mockResolvedValue({
      ...freePlanWithNoModelAccess,
      allowPlugins: false,
    });

    const result = await service.getForUser('u1');

    expect(result.plan?.featureGates).toEqual(expect.objectContaining({ allowPlugins: false }));
  });

  describe('the Deep research allowance', () => {
    it.each([
      [5, 'STANDARD'],
      [0, 'STANDARD'],
      [null, 'LARGE'],
    ])('publishes %s jobs a month at size %s', async (jobs, size) => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({
        ...freePlanWithNoModelAccess,
        deepResearchJobsPerMonth: jobs,
        deepResearchJobSize: size,
      } as unknown as PlanWithAccess);

      const result = await service.getForUser('u1');

      expect(result.plan?.limits.deepResearchJobsPerMonth).toBe(jobs);
      expect(result.plan?.limits.deepResearchJobSize).toBe(size);
    });

    it.each([2_000_000, null])('never publishes the per-job spending cap %s', async (cap) => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({
        ...freePlanWithNoModelAccess,
        deepResearchJobsPerMonth: 5,
        deepResearchJobSize: 'STANDARD',
        deepResearchMaxCostMicroUsdPerJob: cap,
      } as unknown as PlanWithAccess);

      const result = await service.getForUser('u1');

      expect(result.plan?.limits.deepResearchJobsPerMonth).toBe(5);
      expect(JSON.stringify(result)).not.toMatch(/maxCostMicroUsdPerJob/iu);
    });
  });

  describe('feature access and the Thread allowance (ADR-242)', () => {
    const gated = {
      ...freePlanWithNoModelAccess,
      liveVideosAccess: 'LOCKED',
      highlightsAccess: 'HIDDEN',
      threadGenerationAccess: 'ENABLED',
      maxThreadGenerationsPerMonth: 5,
      maxThreadGenerationsLifetime: 1,
    } as unknown as PlanWithAccess;

    it('publishes the plan state of every product feature and the monthly Threads', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(gated);

      const result = await service.getForUser('u1');

      expect(result.featureAccess).toEqual({
        LIVE_VIDEOS: 'LOCKED',
        HIGHLIGHTS: 'HIDDEN',
        THREAD_GENERATION: 'ENABLED',
      });
      expect(result.plan?.limits.maxThreadGenerationsPerMonth).toBe(5);
      expect(result.plan?.limits.maxThreadGenerationsLifetime).toBe(1);
    });

    it('publishes everything open for an administrator', async () => {
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        role: UserRole.ADMIN,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);

      const result = await service.getForUser('u1');

      expect(result.featureAccess).toEqual({
        LIVE_VIDEOS: 'ENABLED',
        HIGHLIGHTS: 'ENABLED',
        THREAD_GENERATION: 'ENABLED',
      });
      expect(result.plan?.limits.maxThreadGenerationsPerMonth).toBeNull();
    });

    it('publishes everything hidden for a user with no plan', async () => {
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        activePlanId: null,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);

      const result = await service.getForUser('u1');

      expect(result.featureAccess).toEqual({
        LIVE_VIDEOS: 'HIDDEN',
        HIGHLIGHTS: 'HIDDEN',
        THREAD_GENERATION: 'HIDDEN',
      });
    });
  });

  describe('freeCreditMaxModelOutputMicroUsd (ADR-162)', () => {
    beforeEach(() => {
      walletMock.getBalances.mockResolvedValue({ availableMicroUsd: 0n } as never);
    });

    it('carries the plan price limit as a number', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({
        ...freePlanWithNoModelAccess,
        creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000n,
      } as unknown as PlanWithAccess);
      expect((await service.getForUser('u1')).freeCreditMaxModelOutputMicroUsd).toBe(5_000_000);
    });

    it('is null when the plan sets no limit', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({
        ...freePlanWithNoModelAccess,
        creditConnectorFreeMaxModelOutputMicroUsd: null,
      } as unknown as PlanWithAccess);
      expect((await service.getForUser('u1')).freeCreditMaxModelOutputMicroUsd).toBeNull();
    });

    it('is always null for an administrator, whatever the plan says', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({
        ...freePlanWithNoModelAccess,
        creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000n,
      } as unknown as PlanWithAccess);
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        role: UserRole.ADMIN,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);
      expect((await service.getForUser('u1')).freeCreditMaxModelOutputMicroUsd).toBeNull();
    });
  });

  describe('creditFallbackMode (ADR-161)', () => {
    beforeEach(() => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(freePlanWithNoModelAccess);
    });

    const withMode = (mode: CreditFallbackMode | undefined, role: UserRole = UserRole.USER) =>
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        role,
        creditFallbackMode: mode,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);

    it('projects STOP when the user chose it', async () => {
      withMode(CreditFallbackMode.STOP);
      expect((await service.getForUser('u1')).creditFallbackMode).toBe(CreditFallbackMode.STOP);
    });

    it('projects ASK when the user chose it (2026-12-12)', async () => {
      withMode(CreditFallbackMode.ASK);
      expect((await service.getForUser('u1')).creditFallbackMode).toBe(CreditFallbackMode.ASK);
    });

    it('projects FALLBACK when the user chose it', async () => {
      withMode(CreditFallbackMode.FALLBACK);
      expect((await service.getForUser('u1')).creditFallbackMode).toBe(CreditFallbackMode.FALLBACK);
    });

    it('defaults to FALLBACK when the row carries no value', async () => {
      withMode(undefined);
      expect((await service.getForUser('u1')).creditFallbackMode).toBe(CreditFallbackMode.FALLBACK);
    });

    it('projects the stored value for an admin too', async () => {
      withMode(CreditFallbackMode.STOP, UserRole.ADMIN);
      expect((await service.getForUser('u1')).creditFallbackMode).toBe(CreditFallbackMode.STOP);
    });
  });

  describe('hasPaygCredit (ADR-139)', () => {
    const balances = (available: bigint): Awaited<ReturnType<CreditWalletService['getBalances']>> =>
      ({ availableMicroUsd: available }) as unknown as Awaited<
        ReturnType<CreditWalletService['getBalances']>
      >;

    beforeEach(() => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(freePlanWithNoModelAccess);
    });

    it('is true when metering is on and the wallet has credit', async () => {
      walletMock.getBalances.mockResolvedValue(balances(1_000_000n));
      expect((await service.getForUser('u1')).hasPaygCredit).toBe(true);
    });

    it('is false when the wallet is empty', async () => {
      walletMock.getBalances.mockResolvedValue(balances(0n));
      expect((await service.getForUser('u1')).hasPaygCredit).toBe(false);
    });

    it('is false when metering is off, without reading the wallet', async () => {
      settingsMock.isEnabled.mockResolvedValue(false);
      expect((await service.getForUser('u1')).hasPaygCredit).toBe(false);
      expect(walletMock.getBalances).not.toHaveBeenCalled();
    });

    it('fails closed when the wallet read throws', async () => {
      walletMock.getBalances.mockRejectedValue(new Error('db down'));
      expect((await service.getForUser('u1')).hasPaygCredit).toBe(false);
    });

    describe('paygWallet figures for the AUTO credit guard (ADR-161 amendment)', () => {
      const wallet = (grant: bigint, purchased: bigint, reserved: bigint) =>
        ({
          availableMicroUsd: grant + purchased - reserved,
          wallet: {
            grantMicroUsd: grant,
            purchasedMicroUsd: purchased,
            reservedMicroUsd: reserved,
          },
        }) as unknown as Awaited<ReturnType<CreditWalletService['getBalances']>>;

      it('carries the allowance still free and the purchased credit', async () => {
        walletMock.getBalances.mockResolvedValue(wallet(400_000n, 1_000_000n, 100_000n));
        expect((await service.getForUser('u1')).paygWallet).toEqual({
          grantAvailableMicroUsd: 300_000,
          purchasedMicroUsd: 1_000_000,
          turnCeilingMicroUsd: 150_000,
        });
      });

      it('carries the free-turn ceiling setting as a plain integer, and follows an admin change', async () => {
        walletMock.getBalances.mockResolvedValue(wallet(400_000n, 0n, 0n));
        let stored = '90000';
        const reader = createSettingsReader(async () => [
          storedRow('auth.freeTurnCeilingMicroUsd', stored),
        ]);
        await reader.refresh();
        tunables = reader;
        service = new EntitlementsService(
          authRepoMock as unknown as AuthRepository,
          rolesServiceMock as unknown as RolesService,
          plansRepoMock as unknown as PlansRepository,
          quotaServiceMock as unknown as QuotaService,
          walletMock as unknown as CreditWalletService,
          settingsMock as unknown as SystemSettingService,
          reader,
          {
            accessFor: () => Promise.resolve({ hiddenModels: [], creditUnlockedModels: [] }),
          } as never,
        );
        const first = (await service.getForUser('u1')).paygWallet;
        expect(first?.turnCeilingMicroUsd).toBe(90_000);
        expect(Number.isSafeInteger(first?.turnCeilingMicroUsd)).toBe(true);

        stored = '200000';
        await reader.invalidate(['auth.freeTurnCeilingMicroUsd']);
        expect((await service.getForUser('u1')).paygWallet?.turnCeilingMicroUsd).toBe(200_000);
      });

      it('reads the whole wallet as unavailable (hasPaygCredit false, no figures) when the ceiling cannot be read before the first load', async () => {
        walletMock.getBalances.mockResolvedValue(wallet(400_000n, 0n, 0n));
        const neverLoaded = createSettingsReader(async () => {
          throw new Error('database down');
        });
        service = new EntitlementsService(
          authRepoMock as unknown as AuthRepository,
          rolesServiceMock as unknown as RolesService,
          plansRepoMock as unknown as PlansRepository,
          quotaServiceMock as unknown as QuotaService,
          walletMock as unknown as CreditWalletService,
          settingsMock as unknown as SystemSettingService,
          neverLoaded,
          {
            accessFor: () => Promise.resolve({ hiddenModels: [], creditUnlockedModels: [] }),
          } as never,
        );
        const entitlements = await service.getForUser('u1');
        expect(entitlements.paygWallet).toBeNull();
        expect(entitlements.hasPaygCredit).toBe(false);
      });

      it('never reports a negative allowance when holds exceed it', async () => {
        walletMock.getBalances.mockResolvedValue(wallet(50_000n, 1_000_000n, 200_000n));
        expect((await service.getForUser('u1')).paygWallet).toEqual({
          grantAvailableMicroUsd: 0,
          purchasedMicroUsd: 1_000_000,
          turnCeilingMicroUsd: 150_000,
        });
      });

      it('is null when metering is off, when the wallet cannot be read and for an admin', async () => {
        settingsMock.isEnabled.mockResolvedValue(false);
        expect((await service.getForUser('u1')).paygWallet).toBeNull();
        settingsMock.isEnabled.mockResolvedValue(true);
        walletMock.getBalances.mockRejectedValue(new Error('db down'));
        expect((await service.getForUser('u1')).paygWallet).toBeNull();
        authRepoMock.findUserById.mockResolvedValue({
          ...baseUser,
          role: UserRole.ADMIN,
        } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);
        expect((await service.getForUser('u1')).paygWallet).toBeNull();
      });
    });

    it('is false for an admin without touching the wallet', async () => {
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        role: UserRole.ADMIN,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);
      expect((await service.getForUser('u1')).hasPaygCredit).toBe(false);
      expect(walletMock.getBalances).not.toHaveBeenCalled();
    });
  });

  it('returns allowedModels=[] (no restriction) when the plan has zero PlanModelAccess rows', async () => {
    plansRepoMock.findById.mockResolvedValue(freePlanWithNoModelAccess);
    plansRepoMock.findEffectiveForUser.mockResolvedValue(freePlanWithNoModelAccess);

    const result = await service.getForUser('u1');

    // Empty allowedModels === "no plan-side restriction configured". The chat
    // ModelSelector then sources its full list from GET /connectors/available-models
    // without any client-side filtering. This is the v1 hot path the type
    // comment in entitlements.types.ts pins as the default behaviour.
    expect(result.allowedModels).toEqual([]);
    expect(result.allowedProviders).toEqual([]);
    expect(result.modelAccessMode).toBe(PlanModelAccessMode.ALLOW_ALL);
    expect(result.plan).not.toBeNull();
    expect(result.plan?.slug).toBe('free');
    expect(result.plan?.limits).toEqual({
      dailyTokens: 50000,
      weeklyTokens: null,
      monthlyTokens: null,
      chatsPerDay: null,
      messagesPerDay: null,
      workspaceConnections: null,
      contextPacks: null,
      memoryItems: null,
    });
    expect(result.quota.adminBypass).toBe(false);
  });

  it('returns presentation-safe expired trial state at the inclusive deadline', async () => {
    plansRepoMock.findActiveTrialState.mockResolvedValue({
      isTrial: true,
      expiresAt: new Date('2026-08-09T12:00:00.000Z'),
    });
    vi.useFakeTimers().setSystemTime(new Date('2026-08-09T12:00:00.000Z'));
    plansRepoMock.findEffectiveForUser.mockResolvedValue(null);
    plansRepoMock.findDefault.mockResolvedValue(freePlanWithNoModelAccess);
    const result = await service.getForUser('u1');
    expect(result.plan).toMatchObject({
      isTrial: true,
      trialEndsAt: '2026-08-09T12:00:00.000Z',
      isTrialExpired: true,
    });
    vi.useRealTimers();
  });

  it('returns only isAllowed=true rows when PlanModelAccess is populated', async () => {
    const planWithMixedAccess: PlanWithAccess = {
      ...freePlanWithNoModelAccess,
      modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
      modelAccess: [
        {
          id: 'pma1',
          planId: 'plan-free',
          provider: 'OPENAI',
          model: 'gpt-4.1',
          isAllowed: true,
          allowAsPrimary: true,
          allowAsFallback: true,
          allowAsJudge: false,
          allowInCompare: true,
          dailyTokenLimitOverride: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'pma2',
          planId: 'plan-free',
          provider: 'ANTHROPIC',
          model: 'claude-opus-4',
          isAllowed: false,
          allowAsPrimary: false,
          allowAsFallback: false,
          allowAsJudge: false,
          allowInCompare: false,
          dailyTokenLimitOverride: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    } as unknown as PlanWithAccess;

    plansRepoMock.findById.mockResolvedValue(planWithMixedAccess);
    plansRepoMock.findEffectiveForUser.mockResolvedValue(planWithMixedAccess);

    const result = await service.getForUser('u1');

    expect(result.allowedModels).toHaveLength(1);
    expect(result.allowedModels[0]?.provider).toBe('OPENAI');
    expect(result.allowedModels[0]?.model).toBe('gpt-4.1');
    expect(result.allowedProviders).toEqual(['OPENAI']);
    expect(result.modelAccessMode).toBe(PlanModelAccessMode.ALLOW_LIST);
  });

  it('returns allowedModels=[] when the user has no active plan', async () => {
    authRepoMock.findUserById.mockResolvedValue({
      ...baseUser,
      activePlanId: null,
    } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);

    const result = await service.getForUser('u1');

    expect(result.allowedModels).toEqual([]);
    expect(result.modelAccessMode).toBe(PlanModelAccessMode.DENY_ALL);
    expect(result.plan).toBeNull();
  });

  it('falls back to the free plan when the paid assignment has expired', async () => {
    plansRepoMock.findEffectiveForUser.mockResolvedValue(null);
    plansRepoMock.findDefault.mockResolvedValue(freePlanWithNoModelAccess);

    const result = await service.getForUser('u1');

    expect(result.plan?.slug).toBe('free');
    expect(plansRepoMock.findById).not.toHaveBeenCalled();
  });

  it('returns one centralized unlimited effective plan for an admin assigned a restricted plan', async () => {
    authRepoMock.findUserById.mockResolvedValue({
      ...baseUser,
      role: UserRole.ADMIN,
      activePlanId: 'plan-team',
    } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);
    plansRepoMock.findEffectiveForUser.mockResolvedValue({
      ...freePlanWithNoModelAccess,
      id: 'plan-team',
      name: 'Team',
      slug: 'team',
      dailyTokenQuota: 5000,
      weeklyTokenQuota: 10_000,
      monthlyTokenQuota: 20_000,
      maxChatsPerDay: 5,
      allowResearchMode: false,
      allowCriticReview: false,
    } as unknown as PlanWithAccess);

    const result = await service.getForUser('u1');

    expect(result.plan).toEqual({
      id: 'admin-unlimited',
      slug: 'admin',
      name: 'Admin',
      isTrial: false,
      trialEndsAt: null,
      isTrialExpired: false,
      limits: {
        dailyTokens: null,
        weeklyTokens: null,
        monthlyTokens: null,
        chatsPerDay: null,
        messagesPerDay: null,
        maxInputTokensPerCall: null,
        workspaceConnections: null,
        contextPacks: null,
        memoryItems: null,
        maxVideoSeconds: null,
        maxInstalledPlugins: null,
        maxUserMcpServers: null,
        maxPluginCallsPerDay: null,
        maxThreadGenerationsPerMonth: null,
        maxThreadGenerationsLifetime: null,
        deepResearchJobsPerMonth: null,
        deepResearchJobSize: 'LARGE',
      },
      featureGates: {
        allowCompareMode: true,
        allowJudgeMode: true,
        allowResearchMode: true,
        allowCriticReview: true,
        allowWorkspaces: true,
        allowMemory: true,
        allowContextPacks: true,
        allowConsensusMode: true,
        allowEscalationChain: true,
        allowRepairLab: true,
        allowTaskDecomposer: true,
        allowBestOfN: true,
        allowVerifier: true,
        allowPipelineLab: true,
        allowCostEnsemble: true,
        allowRolePack: true,
        allowImageGeneration: true,
        allowHelperVision: true,
        allowTextToSpeech: true,
        allowPlugins: true,
      },
    });
    expect(result.modelAccessMode).toBe(PlanModelAccessMode.ALLOW_ALL);
    expect(result.allowedModels).toEqual([]);
    expect(result.allowedProviders).toEqual([]);
    expect(result.quota).toEqual({
      dailyLimit: 0,
      used: 0,
      remaining: 0,
      windows: [],
      unlimited: true,
      adminBypass: true,
    });
    expect(plansRepoMock.findEffectiveForUser).not.toHaveBeenCalled();
    expect(quotaServiceMock.getSnapshot).not.toHaveBeenCalled();
  });

  // REQ-QUOTA-001: only the yes/no leaves auth-service. The ceiling and the amount spent are margin figures.
  describe('bought credit past a used-up token window', () => {
    const paidPlan = {
      ...freePlanWithNoModelAccess,
      id: 'plan-pro',
      slug: 'pro',
      isDefault: false,
      isTrial: false,
      dailyTokenQuota: 50_000,
      monthlyTokenQuota: 100_000,
    };
    const windows = (monthUsed: number) => [
      { window: QuotaWindow.DAY, limit: 50_000, used: 10 },
      { window: QuotaWindow.MONTH, limit: 100_000, used: monthUsed },
    ];
    const snapshot = (monthUsed: number) => ({
      dailyLimit: 50_000,
      used: 10,
      remaining: 49_990,
      windows: windows(monthUsed),
    });
    const wallet = (grant: bigint, purchased: bigint) =>
      ({
        availableMicroUsd: grant + purchased,
        wallet: { grantMicroUsd: grant, purchasedMicroUsd: purchased, reservedMicroUsd: 0n },
      }) as never;

    beforeEach(() => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(paidPlan);
      quotaServiceMock.getSnapshot.mockResolvedValue(snapshot(120_000));
      walletMock.getBalances.mockResolvedValue(wallet(0n, 1_000_000n));
    });

    it.each([
      ['refuses a plain read', false, 1_000_000n, false],
      ['passes a credit-paid call with bought credit left', true, 1_000_000n, true],
      ['refuses a credit-paid call with no bought credit', true, 0n, false],
    ])('an ended trial %s', async (_label, creditPays, purchased, passes) => {
      authRepoMock.findUserById.mockResolvedValue({
        id: 'u1',
        role: 'USER',
        activePlanId: 'p',
      } as never);
      plansRepoMock.findActiveTrialState.mockResolvedValue({
        isTrial: true,
        expiresAt: new Date(0),
      });
      walletMock.getBalances.mockResolvedValue(wallet(5_000_000n, purchased));

      const read = service.getEnforcedForUser('u1', { creditPays });

      await (passes
        ? expect(read).resolves.toBeDefined()
        : expect(read).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' }));
    });

    it('says bought credit continues, and still shows what the window used', async () => {
      const { quota } = await service.getForUser('u1');

      expect(quota.boughtCreditContinues).toBe(true);
      expect(quota.windows).toEqual(windows(120_000));
      // The job hold is only for calls the platform pays: it keeps the day.
      expect(await service.resolveDailyLimit('u1')).not.toHaveProperty('boughtCreditContinues');
    });

    describe('and the models it unlocks (ADR-350)', () => {
      // Hides one key while the bought credit it is told about is under $13.20.
      const accessFor = vi.fn(async (_plan: unknown, bought: () => Promise<bigint>) => ({
        hiddenModels: (await bought()) < 13_200_000n ? ['OPENAI/astra'] : [],
        creditUnlockedModels: [],
      }));
      const hiddenNow = async (): Promise<string[]> =>
        (
          await new EntitlementsService(
            authRepoMock as unknown as AuthRepository,
            rolesServiceMock as unknown as RolesService,
            plansRepoMock as unknown as PlansRepository,
            quotaServiceMock as unknown as QuotaService,
            walletMock as unknown as CreditWalletService,
            settingsMock as unknown as SystemSettingService,
            tunables,
            { accessFor } as never,
          ).getForUser('u1')
        ).hiddenModels;

      it('counts bought credit only, net of what holds take from it', async () => {
        walletMock.getBalances.mockResolvedValue(wallet(50_000_000n, 13_199_999n));
        expect(await hiddenNow()).toEqual(['OPENAI/astra']);
        walletMock.getBalances.mockResolvedValue(wallet(0n, 13_200_000n));
        expect(await hiddenNow()).toEqual([]);
        walletMock.getBalances.mockResolvedValue({
          availableMicroUsd: 13_100_000n,
          wallet: {
            grantMicroUsd: 0n,
            purchasedMicroUsd: 13_200_000n,
            reservedMicroUsd: 100_000n,
          },
        } as never);
        expect(await hiddenNow()).toEqual(['OPENAI/astra']);
      });

      it('fails closed when the wallet cannot be read or charging is off', async () => {
        walletMock.getBalances.mockRejectedValue(new Error('db down'));
        expect(await hiddenNow()).toEqual(['OPENAI/astra']);
        walletMock.getBalances.mockResolvedValue(wallet(0n, 40_000_000n));
        settingsMock.isEnabled.mockResolvedValue(false);
        expect(await hiddenNow()).toEqual(['OPENAI/astra']);
      });

      it('never asks for an administrator', async () => {
        accessFor.mockClear();
        authRepoMock.findUserById.mockResolvedValue({ ...baseUser, role: UserRole.ADMIN } as never);
        expect(await hiddenNow()).toEqual([]);
        expect(accessFor).not.toHaveBeenCalled();
      });
    });

    it('changes nothing while credit charging is off', async () => {
      settingsMock.isEnabled.mockResolvedValue(false);

      const { quota } = await service.getForUser('u1');

      expect(quota).not.toHaveProperty('boughtCreditContinues');
      expect(await service.resolveDailyLimit('u1')).not.toHaveProperty('boughtCreditContinues');
    });

    it.each([
      ['no credit', 0n],
      ['only plan credit', 5_000_000n],
    ])('stays refused with %s', async (_label, grant) => {
      walletMock.getBalances.mockResolvedValue(wallet(grant, 0n));

      expect((await service.getForUser('u1')).quota).not.toHaveProperty('boughtCreditContinues');
    });

    it('says it while the windows still have room, for a prompt that may not fit', async () => {
      quotaServiceMock.getSnapshot.mockResolvedValue(snapshot(99_999));

      expect((await service.getForUser('u1')).quota.boughtCreditContinues).toBe(true);
    });

    it('includes a Free user who bought credit, and no Free user without it', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue({ ...paidPlan, isDefault: true });

      expect((await service.getForUser('u1')).quota.boughtCreditContinues).toBe(true);
      walletMock.getBalances.mockResolvedValue(wallet(5_000_000n, 0n));
      expect((await service.getForUser('u1')).quota).not.toHaveProperty('boughtCreditContinues');
    });
  });

  describe('monthly provider cost limit in the quota payload', () => {
    const planWithCeiling = {
      ...freePlanWithNoModelAccess,
      monthlyProviderCostCeilingMicroUsd: 300_000n,
    } as unknown as PlanWithAccess;

    it.each([true, false])('publishes providerCostReached %s and no figure', async (reached) => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(planWithCeiling);
      quotaServiceMock.isProviderCostReached.mockResolvedValue(reached);

      const result = await service.getForUser('u1');

      expect(result.quota.providerCostReached).toBe(reached);
      expect(quotaServiceMock.isProviderCostReached).toHaveBeenCalledWith('u1', 300_000n);
      expect(JSON.stringify(result)).not.toMatch(/300000|CostCeiling|spent/u);
    });

    it('asks with no ceiling when the plan has none', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(freePlanWithNoModelAccess);

      await service.getForUser('u1');

      expect(quotaServiceMock.isProviderCostReached).toHaveBeenCalledWith('u1', null);
    });

    it('never asks for an administrator', async () => {
      authRepoMock.findUserById.mockResolvedValue({
        ...baseUser,
        role: UserRole.ADMIN,
      } as unknown as Awaited<ReturnType<AuthRepository['findUserById']>>);

      const result = await service.getForUser('u1');

      expect(result.quota.providerCostReached).toBeUndefined();
      expect(quotaServiceMock.isProviderCostReached).not.toHaveBeenCalled();
    });

    // Bought credit continues past the limit: only the wallet's purchased half counts, and it fails closed.
    it.each([
      ['bought credit left', 0n, 1_000_000n, 0n, false],
      ['only the plan grant left', 400_000n, 0n, 0n, true],
      ['bought credit all held', 0n, 1_000_000n, 1_000_000n, true],
    ])('at the limit with %s', async (_label, grant, purchased, reserved, blocked) => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(planWithCeiling);
      quotaServiceMock.isProviderCostReached.mockResolvedValue(true);
      walletMock.getBalances.mockResolvedValue({
        availableMicroUsd: grant + purchased - reserved,
        wallet: {
          grantMicroUsd: grant,
          purchasedMicroUsd: purchased,
          reservedMicroUsd: reserved,
        },
      } as never);

      expect((await service.getForUser('u1')).quota.providerCostReached).toBe(blocked);
      await expect(service.resolveDailyLimit('u1')).resolves.toMatchObject({
        // A job hold pays nothing from credit, so bought credit does not lift it.
        providerCostCeilingMicroUsd: 300_000n,
      });
    });

    it('stays blocked when the wallet cannot be read or credit billing is off', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(planWithCeiling);
      quotaServiceMock.isProviderCostReached.mockResolvedValue(true);
      walletMock.getBalances.mockRejectedValue(new Error('db down'));
      expect((await service.getForUser('u1')).quota.providerCostReached).toBe(true);

      settingsMock.isEnabled.mockResolvedValue(false);
      expect((await service.getForUser('u1')).quota.providerCostReached).toBe(true);
    });

    it('fails the read, as a token window read does, when the cost cannot be read', async () => {
      plansRepoMock.findEffectiveForUser.mockResolvedValue(planWithCeiling);
      quotaServiceMock.isProviderCostReached.mockRejectedValue(new Error('database away'));

      await expect(service.getForUser('u1')).rejects.toThrow('database away');
    });
  });
});
