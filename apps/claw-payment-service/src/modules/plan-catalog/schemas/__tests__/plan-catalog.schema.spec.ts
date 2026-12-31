import { planCatalogResponseSchema } from '../plan-catalog.schema';

const featureGates = {
  allowCompareMode: false,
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
};

function makeCatalogEntry(): Record<string, unknown> {
  return {
    id: 'plan-free',
    slug: 'free',
    name: 'Free',
    description: null,
    displayOrder: 0,
    isDefault: true,
    dailyTokenQuota: 300_000,
    weeklyTokenQuota: 20_000,
    monthlyTokenQuota: null,
    maxChatsPerDay: 5,
    maxMessagesPerDay: 250,
    maxWorkspaceConnections: 5,
    maxContextPacks: 10,
    maxMemoryItems: 10,
    featureGates,
    prices: [],
    features: [],
  };
}

describe('planCatalogResponseSchema', () => {
  it('accepts the complete quota and feature-gate contract', () => {
    expect(planCatalogResponseSchema.safeParse([makeCatalogEntry()]).success).toBe(true);
  });

  it('refuses a catalog entry missing a feature gate', () => {
    const entry = makeCatalogEntry();
    entry.featureGates = { ...featureGates, allowRolePack: undefined };

    expect(planCatalogResponseSchema.safeParse([entry]).success).toBe(false);
  });

  it('passes on who may start a paid Deep research job and how long reports are kept', () => {
    const parsed = planCatalogResponseSchema.safeParse([
      { ...makeCatalogEntry(), deepResearchPayAsYouGo: true, deepResearchRetentionDays: 0 },
    ]);

    expect(parsed.success && parsed.data[0]).toMatchObject({
      deepResearchPayAsYouGo: true,
      deepResearchRetentionDays: 0,
    });
  });

  describe('connector-credit rate', () => {
    it('carries the rate through so the billing page can show the grant', () => {
      const parsed = planCatalogResponseSchema.safeParse([
        { ...makeCatalogEntry(), paygCreditPercentBps: 3_000 },
      ]);

      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data[0]?.paygCreditPercentBps).toBe(3_000);
    });

    it('defaults to zero when auth has not shipped the column', () => {
      // Renders "no connector credit" rather than deriving a figure from
      // undefined. Quoting a credit ClawAI does not grant is the one failure
      // worth being conservative about.
      const parsed = planCatalogResponseSchema.safeParse([makeCatalogEntry()]);

      expect(parsed.success && parsed.data[0]?.paygCreditPercentBps).toBe(0);
    });

    it('refuses a rate above 100% of the plan price', () => {
      // A plan cannot grant more credit than it charges, and a schema drift
      // that said otherwise would advertise money nobody will receive.
      const parsed = planCatalogResponseSchema.safeParse([
        { ...makeCatalogEntry(), paygCreditPercentBps: 10_001 },
      ]);

      expect(parsed.success).toBe(false);
    });

    it('refuses a negative or fractional rate', () => {
      for (const bps of [-1, 12.5]) {
        expect(
          planCatalogResponseSchema.safeParse([
            { ...makeCatalogEntry(), paygCreditPercentBps: bps },
          ]).success,
        ).toBe(false);
      }
    });
  });

  // The billing plan cards read these (ADR-242). Dropping them silently left every card without a
  // line for Live, Highlight or Thread creation.
  describe('product features', () => {
    const parseOne = (extra: Record<string, unknown>) =>
      planCatalogResponseSchema.safeParse([{ ...makeCatalogEntry(), ...extra }]);

    it('keeps the feature states and the Thread allowance', () => {
      const parsed = parseOne({
        featureAccess: {
          LIVE_VIDEOS: 'ENABLED',
          HIGHLIGHTS: 'LOCKED',
          THREAD_GENERATION: 'HIDDEN',
        },
        maxThreadGenerationsPerMonth: 5,
        maxThreadGenerationsLifetime: null,
      });

      expect(parsed.success && parsed.data[0]).toMatchObject({
        featureAccess: {
          LIVE_VIDEOS: 'ENABLED',
          HIGHLIGHTS: 'LOCKED',
          THREAD_GENERATION: 'HIDDEN',
        },
        maxThreadGenerationsPerMonth: 5,
        maxThreadGenerationsLifetime: null,
      });
    });

    it('leaves them out for an auth service that sends none', () => {
      const parsed = parseOne({});

      expect(parsed.success && parsed.data[0]?.featureAccess).toBeUndefined();
      expect(parsed.success && parsed.data[0]?.maxThreadGenerationsPerMonth).toBeUndefined();
    });

    it('keeps the Deep research allowance and the price when auth sends them', () => {
      const parsed = parseOne({
        deepResearchJobsPerMonth: 5,
        deepResearchJobSize: 'LARGE',
        deepResearchOveragePriceMicroUsd: 1_000_000,
      });

      expect(parsed.success && parsed.data[0]).toMatchObject({
        deepResearchJobsPerMonth: 5,
        deepResearchJobSize: 'LARGE',
        deepResearchOveragePriceMicroUsd: 1_000_000,
      });
    });

    it('removes the per-job spending cap an older auth-service still sends', () => {
      const parsed = parseOne({ deepResearchMaxCostMicroUsdPerJob: 2_000_000 });

      expect(parsed.success).toBe(true);
      expect(JSON.stringify(parsed.data)).not.toContain('MaxCostMicroUsdPerJob');
    });

    it('keeps null (no cap) and 0 (none) apart', () => {
      expect(parseOne({ deepResearchJobsPerMonth: null }).success).toBe(true);
      const none = parseOne({ deepResearchJobsPerMonth: 0 });
      expect(none.success && none.data[0]?.deepResearchJobsPerMonth).toBe(0);
    });

    it('leaves Deep research out for an auth service that sends none', () => {
      const parsed = parseOne({});

      expect(parsed.success && parsed.data[0]?.deepResearchJobsPerMonth).toBeUndefined();
      expect(parsed.success && parsed.data[0]?.deepResearchJobSize).toBeUndefined();
    });

    it('reads an unknown job size as absent without failing the catalogue', () => {
      const parsed = parseOne({ deepResearchJobsPerMonth: 5, deepResearchJobSize: 'HUGE' });

      expect(parsed.success && parsed.data[0]?.deepResearchJobSize).toBeUndefined();
      expect(parsed.success && parsed.data[0]?.deepResearchJobsPerMonth).toBe(5);
    });

    it('refuses a negative Deep research count', () => {
      expect(parseOne({ deepResearchJobsPerMonth: -1 }).success).toBe(false);
    });

    it('refuses an unknown state or a negative allowance', () => {
      expect(parseOne({ featureAccess: { HIGHLIGHTS: 'MAYBE' } }).success).toBe(false);
      expect(parseOne({ maxThreadGenerationsPerMonth: -1 }).success).toBe(false);
    });
  });
});
