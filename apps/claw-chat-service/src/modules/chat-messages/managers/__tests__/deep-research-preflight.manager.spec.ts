import { DeepResearchJobSize } from '@claw/shared-types';
import { vi } from 'vitest';

import {
  DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
  DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED_CODE,
} from '../../constants/deep-research.constants';
import { DeepResearchReportLength } from '../../enums/deep-research-report-length.enum';
import { DeepResearchModelWarning } from '../../enums/deep-research-state.enum';
import { DeepResearchPreflightManager } from '../deep-research-preflight.manager';

function build(
  options: {
    size?: DeepResearchJobSize;
    remaining?: number | null;
    speed?: number | null;
    writers?: Array<{ provider: string; model: string }>;
    windows?: Record<string, number>;
  } = {},
) {
  const contextWindow = {
    findContextWindowTokens: vi.fn((_p: string, model: string) =>
      Promise.resolve(options.windows?.[model] ?? 200_000),
    ),
  };
  const outputLimit = { find: vi.fn().mockResolvedValue(16_000) };
  const accessControl = {
    deepResearchSizeFor: vi.fn().mockResolvedValue(options.size ?? DeepResearchJobSize.STANDARD),
    remainingTokensFor: vi.fn().mockResolvedValue(options.remaining ?? null),
    assertRoutedAgentModel: vi.fn().mockResolvedValue(undefined),
  };
  const writers = { usableWriters: vi.fn().mockResolvedValue(options.writers ?? []) };
  const speed = { tokensPerSecond: vi.fn().mockResolvedValue(options.speed ?? null) };
  const manager = new DeepResearchPreflightManager(
    contextWindow as never,
    outputLimit as never,
    accessControl as never,
    undefined,
    writers as never,
    speed as never,
  );
  return { manager, accessControl, writers, speed };
}

describe('the report length of the plan size (A8)', () => {
  it('prices the Standard plan at its own words and the Large plan at more', async () => {
    const standard = await build().manager.check('u', 'GEMINI', 'big');
    const large = await build({ size: DeepResearchJobSize.LARGE }).manager.check(
      'u',
      'GEMINI',
      'big',
    );

    expect(standard.reportWords).toBe(4000);
    expect(standard.size).toBe(DeepResearchJobSize.STANDARD);
    expect(large.reportWords).toBe(6000);
    expect(large.estimatedTokens).toBeGreaterThan(standard.estimatedTokens);
  });
});

describe('the warning for a slow model', () => {
  it('warns when the measured speed is below the threshold', async () => {
    const t = build({ speed: 8 });

    const check = await t.manager.check('u', 'GEMINI', 'slow');

    expect(check.warnings).toContain(DeepResearchModelWarning.SLOW_STREAMING);
    expect(t.speed.tokensPerSecond).toHaveBeenCalledWith('GEMINI', 'slow');
  });

  it('never warns when the speed cannot be known or is fast enough', async () => {
    expect((await build({ speed: null }).manager.check('u', 'G', 'm')).warnings).toEqual([]);
    expect((await build({ speed: 80 }).manager.check('u', 'G', 'm')).warnings).toEqual([]);
  });
});

describe('a report that does not fit the remaining allowance (N1)', () => {
  it('offers the smaller report, priced, beside the other models that would fit', async () => {
    const t = build({
      remaining: 120_000,
      writers: [{ provider: 'OPENAI', model: 'cheap' }],
      windows: { cheap: 12_000 },
    });

    const check = await t.manager.check('u', 'GEMINI', 'big');

    expect(check.fits).toBe(false);
    expect(check.smallerReport).toMatchObject({ reportWords: 1000, fits: true });
    expect(check.smallerReport?.estimatedTokens).toBeLessThan(check.estimatedTokens);
    expect(check.options?.otherModels).toEqual([
      expect.objectContaining({ provider: 'OPENAI', model: 'cheap' }),
    ]);
  });

  it('says the smaller report does not fit either when the allowance is tiny', async () => {
    const check = await build({ remaining: 1000 }).manager.check('u', 'GEMINI', 'big');

    expect(check.smallerReport?.fits).toBe(false);
    expect(check.options?.otherModels).toEqual([]);
  });

  it('prices the smaller report when the user chose it, and offers it no more', async () => {
    const check = await build({ remaining: 120_000 }).manager.check(
      'u',
      'GEMINI',
      'big',
      DeepResearchReportLength.SMALL,
    );

    expect(check.reportLength).toBe(DeepResearchReportLength.SMALL);
    expect(check.reportWords).toBe(1000);
    expect(check.fits).toBe(true);
    expect(check.smallerReport).toBeNull();
    expect(check.options).toBeNull();
  });

  it('refuses before anything is spent and carries the options in the refusal', async () => {
    const t = build({ remaining: 1000 });
    t.accessControl.assertRoutedAgentModel.mockResolvedValue(undefined);
    const manager = t.manager as unknown as { exposure: { isExposed: () => Promise<boolean> } };
    manager.exposure = { isExposed: () => Promise.resolve(true) };

    const refusal = await t.manager.assertCanWrite('u', 'GEMINI', 'big').catch((e: unknown) => e);

    expect(refusal).toMatchObject({ code: DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE });
    expect(JSON.stringify(refusal)).toContain('smallerReport');
  });
});

describe('the writer allowance before the first search', () => {
  const spent = { limit: 10, used: 10, remaining: 0, meterUsedPercent: 100 };
  const walletOf = (over: Record<string, unknown> = {}) => ({
    availableMicroUsd: 0,
    purchasedMicroUsd: 0,
    adminBypass: false,
    meteringEnabled: true,
    freeAllowance: spent,
    ...over,
  });

  function withWallet(read: () => Promise<unknown>) {
    const t = build();
    const wallet = { read: vi.fn(read) };
    const manager = new DeepResearchPreflightManager(
      { findContextWindowTokens: vi.fn().mockResolvedValue(200_000) } as never,
      { find: vi.fn().mockResolvedValue(16_000) } as never,
      t.accessControl as never,
      undefined,
      undefined,
      undefined,
      wallet as never,
    );
    (manager as unknown as { exposure: { isExposed: () => Promise<boolean> } }).exposure = {
      isExposed: () => Promise.resolve(true),
    };
    return { manager, wallet, accessControl: t.accessControl };
  }

  it('refuses a credit model whose free requests are used up, before any token estimate', async () => {
    const t = withWallet(() => Promise.resolve(walletOf()));

    const refusal = await t.manager.assertCanWrite('u', 'GEMINI', 'big').catch((e: unknown) => e);

    expect(refusal).toMatchObject({
      code: DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED_CODE,
      messageKey: 'deepResearch.writerAllowanceExhausted',
    });
    expect(t.accessControl.remainingTokensFor).not.toHaveBeenCalled();
  });

  it('starts when the allowance is open', async () => {
    const t = withWallet(() =>
      Promise.resolve(
        walletOf({ freeAllowance: { limit: 10, used: 1, remaining: 9, meterUsedPercent: 10 } }),
      ),
    );

    await expect(t.manager.assertCanWrite('u', 'GEMINI', 'big')).resolves.toMatchObject({
      fits: true,
    });
  });

  it('starts when the wallet cannot be read (a blip never blocks every job)', async () => {
    const t = withWallet(() => Promise.resolve(null));

    await expect(t.manager.assertCanWrite('u', 'GEMINI', 'big')).resolves.toMatchObject({
      fits: true,
    });
  });

  it('never refuses an administrator or an included model', async () => {
    const admin = withWallet(() => Promise.resolve(walletOf({ adminBypass: true })));
    await expect(admin.manager.assertCanWrite('a', 'GEMINI', 'big')).resolves.toBeDefined();

    const included = withWallet(() => Promise.resolve(walletOf()));
    await expect(included.manager.assertCanWrite('u', 'OLLAMA', 'free')).resolves.toBeDefined();
  });
});
