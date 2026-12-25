import { type Mock, vi } from 'vitest';
import { BillingErrorCode, PaygBillingMode, PaygSurface, UserRole } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ModelRateClient } from '../../clients/model-rate.client';
import { CreditReservationManager } from '../credit-reservation.manager';
import { gatedWalletMock, movedCount } from './support/wallet-gate.helper';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ ROUTING_SERVICE_URL: 'https://routing.test' }) },
}));

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Service tok',
}));

/**
 * The media margin (setting auth.mediaMarginBps, default 20%): a picture, a song or a second of video is held and
 * charged at the vendor cost plus the margin, rounded up, in one place. The vendor cost stays on the usage row,
 * and the charged amount and the margin are kept beside it. Text carries no margin. The real rate client and the
 * real manager, reserve then finalize.
 */

const VIDEO_RATE_PER_SECOND = 69_504;

const routingAnswer = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  provider: 'GEMINI',
  model: 'gemini-omni-1.2-flash@720p',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: null,
  outputPerMillionMicroUsd: null,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: VIDEO_RATE_PER_SECOND,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  costClass: 'PREMIUM',
  isAdminOverride: false,
  effectiveFrom: '2026-12-24T00:00:00.000Z',
  lastVerifiedAt: null,
  source: 'SEED',
  isPriced: true,
  isFallbackRate: false,
  localComputeOwnership: null,
  ...overrides,
});

const RICH = 1_000_000_000_000n;

const wallet = {
  id: 'wallet-1',
  userId: 'user-1',
  grantMicroUsd: RICH,
  purchasedMicroUsd: 0n,
  reservedMicroUsd: 0n,
};

const record = (held: bigint, overrides: Record<string, unknown> = {}) => ({
  userId: 'user-1',
  reservationId: 'res-1',
  requestId: 'req-1',
  provider: 'GEMINI',
  model: 'gemini-omni-1.2-flash@720p',
  workflow: null,
  isPayg: true,
  isFreeAllowance: false,
  creditGrantMicroUsd: held,
  creditPurchasedMicroUsd: 0n,
  estimatedCostMicroUsd: 0n,
  dayKey: '2026-12-24',
  weekKey: '2026-W52',
  monthKey: '2026-12',
  ...overrides,
});

type Built = {
  manager: CreditReservationManager;
  wallets: { applyHold: Mock; applySettlement: Mock };
  usage: { findByReservationId: Mock; markFinalized: Mock };
  lateSettles: { book: Mock };
};

const build = async (
  options: { marginBps?: number; surface?: PaygSurface } = {},
): Promise<Built> => {
  const rates = new ModelRateClient({
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    del: vi.fn().mockResolvedValue(undefined),
  } as unknown as RedisService);
  const wallets = {
    ensure: vi.fn().mockResolvedValue(wallet),
    getBalances: vi.fn().mockResolvedValue({ wallet, availableMicroUsd: RICH }),
    applyHold: vi.fn().mockResolvedValue(wallet),
    applySettlement: gatedWalletMock((input: { actualMicroUsd: bigint }) => ({
      chargedMicroUsd: input.actualMicroUsd,
      refundedMicroUsd: 0n,
      availableAfterMicroUsd: RICH,
      periodGrantMicroUsd: RICH,
    })),
  };
  const usage = {
    markFinalized: vi.fn().mockResolvedValue(1),
    findByReservationId: vi.fn(),
    createReservation: vi.fn().mockResolvedValue(record(0n)),
    findOpenPaygReservation: vi.fn().mockResolvedValue(null),
  };
  const lateSettles = { book: vi.fn().mockResolvedValue(null) };
  const settings = createSettingsReader(() =>
    Promise.resolve(
      options.marginBps === undefined
        ? []
        : [storedRow('auth.mediaMarginBps', String(options.marginBps))],
    ),
  );
  await settings.refresh();
  const manager = new CreditReservationManager(
    {
      getClient: vi.fn().mockReturnValue({
        eval: vi.fn().mockResolvedValue([1, '', '0', '0']),
        mget: vi.fn().mockResolvedValue([null, null]),
      }),
    } as unknown as RedisService,
    wallets as never,
    {
      ensureCurrentPeriod: vi.fn().mockResolvedValue({ wallet, availableMicroUsd: RICH }),
    } as never,
    rates,
    { getPolicy: vi.fn().mockResolvedValue({ GEMINI: true }) } as never,
    { isEnabled: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) } as never,
    usage as never,
    { findUserById: vi.fn().mockResolvedValue({ id: 'user-1', role: UserRole.USER }) } as never,
    { publishBalanceState: vi.fn().mockResolvedValue(undefined) } as never,
    {
      findReservationAttribution: vi
        .fn()
        .mockResolvedValue({ surface: options.surface ?? PaygSurface.VIDEO, workflow: null }),
    } as never,
    { resolvePolicy: vi.fn().mockResolvedValue(null) } as never,
    { resolve: vi.fn().mockResolvedValue(PaygBillingMode.PAYG) } as never,
    {
      spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined),
      settleForReservation: vi.fn().mockResolvedValue(undefined),
    } as never,
    { resolve: vi.fn().mockResolvedValue(null) } as never,
    settings,
    lateSettles as never,
    {
      assertUnderCeiling: vi.fn(),
      isReached: vi.fn().mockResolvedValue(false),
      isTokenWindowShort: vi.fn().mockResolvedValue(false),
    } as never,
  );
  return { manager, wallets, usage, lateSettles };
};

const videoReserve = (seconds: number) => ({
  userId: 'user-1',
  requestId: 'req-1',
  provider: 'GEMINI',
  model: 'gemini-omni-1.2-flash@720p',
  surface: PaygSurface.VIDEO,
  workflow: null,
  promptTokens: 0,
  cachedPromptTokens: 0,
  requestedMaxOutputTokens: 1,
  videoSeconds: seconds,
});

const videoFinalize = (seconds: number) => ({
  reservationId: 'res-1',
  promptTokens: 0,
  completionTokens: 0,
  cachedPromptTokens: 0,
  reasoningTokens: 0,
  toolCalls: 0,
  searchCalls: 0,
  videoSeconds: seconds,
});

const heldOf = (wallets: { applyHold: Mock }): bigint => {
  const split = (
    wallets.applyHold.mock.calls[0]?.[0] as {
      split: { grantMicroUsd: bigint; purchasedMicroUsd: bigint };
    }
  ).split;
  return split.grantMicroUsd + split.purchasedMicroUsd;
};

describe('the media margin on a filmed video', () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: routingAnswer() });
  });

  it('holds and charges the vendor cost plus 20 percent, and keeps both figures', async () => {
    const { manager, wallets, usage } = await build();
    await manager.reserve(videoReserve(8));
    const held = heldOf(wallets);
    usage.findByReservationId.mockResolvedValue(record(held));

    const outcome = await manager.finalize(videoFinalize(8));

    // 8 s x 69,504 = 556,032 vendor; x 1.2 rounded up = 667,239. The hold rounds each rate up first.
    expect(held).toBe(667_240n);
    expect(usage.markFinalized).toHaveBeenCalledWith(
      expect.objectContaining({
        actualCostMicroUsd: 556_032n,
        chargedMicroUsd: 667_239n,
        mediaMarginBps: 2000,
      }),
      undefined,
    );
    expect(wallets.applySettlement).toHaveBeenCalledWith(
      expect.objectContaining({ actualMicroUsd: 667_239n }),
    );
    expect(outcome).toMatchObject({ settled: true });
  });

  it('never charges more than the hold, whatever the units', async () => {
    for (const seconds of [1, 3, 7, 8, 15, 29, 60]) {
      const { manager, wallets, usage } = await build();
      await manager.reserve(videoReserve(seconds));
      const held = heldOf(wallets);
      usage.findByReservationId.mockResolvedValue(record(held));
      await manager.finalize(videoFinalize(seconds));
      const charged = (wallets.applySettlement.mock.calls[0]?.[0] as { actualMicroUsd: bigint })
        .actualMicroUsd;
      expect(charged <= held, String(seconds)).toBe(true);
    }
  });

  it('caps the charge at the hold when the vendor reports more seconds than were held', async () => {
    const { manager, wallets, usage } = await build();
    await manager.reserve(videoReserve(4));
    const held = heldOf(wallets);
    usage.findByReservationId.mockResolvedValue(record(held));

    await manager.finalize(videoFinalize(60));

    expect(wallets.applySettlement).toHaveBeenCalledWith(
      expect.objectContaining({ actualMicroUsd: held }),
    );
  });

  it('follows the setting: 0 sells at cost, 5000 adds half', async () => {
    for (const [marginBps, charged] of [
      [0, 556_032n],
      [5000, 834_048n],
    ] as const) {
      const { manager, wallets, usage } = await build({ marginBps });
      await manager.reserve(videoReserve(8));
      usage.findByReservationId.mockResolvedValue(record(heldOf(wallets)));
      await manager.finalize(videoFinalize(8));
      expect(usage.markFinalized).toHaveBeenCalledWith(
        expect.objectContaining({
          actualCostMicroUsd: 556_032n,
          chargedMicroUsd: charged,
          mediaMarginBps: marginBps,
        }),
        undefined,
      );
    }
  });

  it('adds no margin to a chat call and stores no margin columns for it', async () => {
    vi.mocked(httpRequest).mockResolvedValue({
      ok: true,
      status: 200,
      data: routingAnswer({
        model: 'gemini-3.1-pro-preview',
        inputPerMillionMicroUsd: 2_000_000,
        outputPerMillionMicroUsd: 12_000_000,
        videoPerUnitMicroUsd: null,
      }),
    });
    const { manager, wallets, usage } = await build({ surface: PaygSurface.CHAT });
    await manager.reserve({
      ...videoReserve(0),
      model: 'gemini-3.1-pro-preview',
      surface: PaygSurface.CHAT,
      promptTokens: 1_000,
      requestedMaxOutputTokens: 1_000,
      videoSeconds: undefined,
    });
    usage.findByReservationId.mockResolvedValue(
      record(heldOf(wallets), { model: 'gemini-3.1-pro-preview' }),
    );

    await manager.finalize({ ...videoFinalize(0), promptTokens: 1_000, completionTokens: 1_000 });

    const finalized = usage.markFinalized.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(finalized['actualCostMicroUsd']).toBe(14_000n);
    expect(finalized).not.toHaveProperty('mediaMarginBps');
    expect(finalized).not.toHaveProperty('chargedMicroUsd');
    expect(wallets.applySettlement).toHaveBeenCalledWith(
      expect.objectContaining({ actualMicroUsd: 14_000n }),
    );
  });

  it('refuses a video whose size has no price row, never free', async () => {
    vi.mocked(httpRequest).mockResolvedValue({
      ok: true,
      status: 200,
      data: routingAnswer({ isPriced: false, videoPerUnitMicroUsd: null }),
    });
    const { manager, wallets } = await build();

    await expect(manager.reserve(videoReserve(8))).rejects.toMatchObject({
      code: BillingErrorCode.PAYG_MODEL_UNPRICED,
    });
    expect(wallets.applyHold).not.toHaveBeenCalled();
  });
});

describe('a settle that comes twice, or late', () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: routingAnswer() });
  });

  it('settles once: the second finalize of the same hold moves nothing', async () => {
    const { manager, wallets, usage, lateSettles } = await build();
    await manager.reserve(videoReserve(8));
    usage.findByReservationId.mockResolvedValue(record(heldOf(wallets)));
    usage.markFinalized.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    const first = await manager.finalize(videoFinalize(8));
    const second = await manager.finalize(videoFinalize(8));

    expect(first).toMatchObject({ settled: true });
    expect(second).toMatchObject({ settled: false });
    expect(await movedCount(wallets.applySettlement)).toBe(1);
    expect(lateSettles.book).toHaveBeenCalledTimes(1);
  });

  it('books a settle after the sweeper gave the hold back, with the margin, and answers settled', async () => {
    const { manager, wallets, usage, lateSettles } = await build();
    await manager.reserve(videoReserve(8));
    usage.findByReservationId.mockResolvedValue(record(heldOf(wallets)));
    usage.markFinalized.mockResolvedValue(0);
    lateSettles.book.mockResolvedValue({
      chargedMicroUsd: 667_239n,
      refundedMicroUsd: 0n,
      availableAfterMicroUsd: RICH,
      periodGrantMicroUsd: RICH,
    });

    const outcome = await manager.finalize(videoFinalize(8));

    expect(lateSettles.book).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicroUsd: 667_239n,
        vendorMicroUsd: 556_032n,
        marginBps: 2000,
      }),
    );
    expect(await movedCount(wallets.applySettlement)).toBe(0);
    expect(outcome).toMatchObject({ settled: true });
  });

  it('answers "not settled" when the late booking declines (not swept, or booked before)', async () => {
    const { manager, wallets, usage, lateSettles } = await build();
    await manager.reserve(videoReserve(8));
    usage.findByReservationId.mockResolvedValue(record(heldOf(wallets)));
    usage.markFinalized.mockResolvedValue(0);
    lateSettles.book.mockResolvedValue(null);

    const outcome = await manager.finalize(videoFinalize(8));

    expect(outcome).toMatchObject({ settled: false });
    expect(await movedCount(wallets.applySettlement)).toBe(0);
  });
});
