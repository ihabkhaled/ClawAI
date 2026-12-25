import type { EntitlementsAdapter, PaygMeter } from '@claw/shared-entitlements';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { httpGet } from '@common/utilities';
import { AppConfig } from '../../../app/config/app.config';
import { contentSafetyStub } from '../../content-safety/__tests__/fixtures/content-safety.fixture';
import type { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { CreditVideoMoneyClient } from '../clients/credit-video-money.client';
import { VideoProjectCreateService } from '../services/video-project-create.service';

vi.mock('@common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpGet: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));

const NOW = new Date('2026-12-24T12:00:00.000Z');
const PRICE = 360_000;
const TWO_DOLLARS = 2_000_000;

const SETTINGS = {
  projectsEnabled: true,
  filmedEnabled: true,
  drawnEnabled: true,
  shapes: { landscape: true, portrait: true, square: true },
  maxSeconds: 60,
  maxShots: 12,
  maxPicturesPerVideo: 4,
  picturesEnabled: false,
  jobTimeoutMinutes: 30,
  defaultHeight: 720,
  maxHeight: 1080,
  maxCostCents: 600,
  confirmAboveCents: 100,
  freePerMonth: 1,
  freeMaxSeconds: 15,
  freeMaxCostCents: 20,
  platformDailyCents: 1000,
  quoteValidMinutes: 30,
  director: {
    maxScenes: 12,
    maxCharacters: 4,
    maxPlaces: 4,
    maxReferencesPerShot: 2,
    maxShotPromptChars: 600,
    maxTextChars: 200,
    maxItems: 6,
    maxSayCharsPerSecond: 20,
    maxMaterialChars: 4000,
    maxReplyChars: 20000,
    maxOutputTokens: 4000,
  },
};

const FILMED_BOARD = {
  version: 1,
  kind: 'filmed',
  language: 'en',
  shape: '16:9',
  shots: [
    { id: 'a', seconds: 5, prompt: 'a fox runs' },
    { id: 'b', seconds: 5, prompt: 'a fox sleeps' },
  ],
};

interface Account {
  admin?: boolean;
  planless?: boolean;
  plan: string;
  metering: boolean;
  grant: number;
  purchased: number;
}

/** The two auth-service answers exactly as it gives them: with metering off, entitlements never say there is credit. */
function serviceFor(account: Account) {
  return partsFor(account, SETTINGS, () => PRICE).service;
}

function partsFor(
  account: Account,
  settings: typeof SETTINGS,
  totalFor: (count: number) => number,
) {
  const available = account.grant + account.purchased;
  const entitlements = {
    getEntitlements: vi.fn(async () => ({
      isAdmin: account.admin === true,
      plan: account.admin === true || account.planless === true ? null : { slug: account.plan },
      hasPaygCredit: account.admin !== true && account.metering && available > 0,
    })),
  };
  vi.mocked(httpGet).mockResolvedValue({
    availableMicroUsd: available,
    meteringEnabled: account.metering,
  });
  const meter = {
    quoteMedia: vi.fn(async (items: unknown[]) => ({
      items: items.map(() => ({
        status: 'PRICED',
        chargeMicroUsd: totalFor(items.length) / items.length,
      })),
      totalMicroUsd: totalFor(items.length),
      allPriced: true,
    })),
  };
  const money = new CreditVideoMoneyClient(
    meter as unknown as PaygMeter,
    entitlements as unknown as EntitlementsAdapter,
    {} as MediaSettingsService,
  );
  const store = {
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: 'p1', ...data })),
    countFreeSince: vi.fn(async () => 0),
    platformSpendMicroSince: vi.fn(async () => 0),
  };
  const lifecycle = {
    start: vi.fn(async () => ({})),
    view: vi.fn(async () => ({})),
    require: vi.fn(),
  };
  const service = new VideoProjectCreateService(
    store as never,
    { read: () => settings } as never,
    money,
    { capabilities: vi.fn(async () => ({ enabled: true, maxWaitMs: 1 })) } as never,
    () => NOW,
    lifecycle as never,
    { assertTrialLive: vi.fn(async () => undefined), assertCanGenerate: vi.fn() } as never,
    contentSafetyStub() as never,
  );
  return { service, store, lifecycle };
}

const filmedRequest = {
  userId: 'user-1',
  idempotencyKey: 'chat:m1:FILMED',
  look: 'FILMED',
  bestQuality: false,
  language: 'en',
  shape: '16:9',
  seconds: 10,
  voice: false,
  music: false,
  captions: false,
  storyboard: FILMED_BOARD,
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    AUTH_SERVICE_URL: 'http://auth.test',
  } as unknown as ReturnType<typeof AppConfig.get>);
});

describe.each([false, true])('who may buy a filmed video, metering on=%s', (metering) => {
  const row = (plan: string, grant: number, purchased = 0): Account => ({
    plan,
    metering,
    grant,
    purchased,
  });

  it.each([
    ['Starter with 2 dollars of plan credit', row('starter', TWO_DOLLARS)],
    ['Starter with exactly the price', row('starter', PRICE)],
    ['Starter with purchased credit only', row('starter', 0, TWO_DOLLARS)],
    ['an administrator with an empty wallet', { ...row('starter', 0), admin: true }],
  ])('accepts %s', async (_name, account) => {
    expect(await serviceFor(account).create(filmedRequest)).toMatchObject({ ok: true });
  });

  it.each([
    ['Starter with an empty wallet', row('starter', 0)],
    ['Starter with less than the price', row('starter', PRICE - 1)],
  ])('refuses %s for credit, with the price', async (_name, account) => {
    expect(await serviceFor(account).create(filmedRequest)).toMatchObject({
      ok: false,
      refusal: { code: 'NO_CREDIT', params: { priceMicroUsd: PRICE } },
    });
  });

  it.each([
    ['Free with nothing', row('free', 0)],
    ['Free with purchased credit', row('free', 0, TWO_DOLLARS)],
    ['no plan at all with purchased credit', { ...row('free', 0, TWO_DOLLARS), planless: true }],
  ])('never films for %s', async (_name, account) => {
    expect(await serviceFor(account).create(filmedRequest)).toMatchObject({
      ok: false,
      refusal: { code: 'FREE_NOT_ALLOWED' },
    });
  });
});

const PICTURE_PRICE = 20_000;
const TEXT_BOARD = {
  version: 1,
  shape: '16:9',
  height: 720,
  fps: 30,
  style: 'clean',
  language: 'en',
  captions: false,
  scenes: [{ id: 's1', seconds: 5, kind: 'text', move: 'fade', body: 'Rain fills the lake' }],
};
const drawnRequest = {
  userId: 'user-1',
  idempotencyKey: 'chat:m1:DRAWN',
  look: 'DRAWN',
  bestQuality: false,
  language: 'en',
  shape: '16:9',
  seconds: 5,
  voice: false,
  music: false,
  captions: false,
  storyboard: TEXT_BOARD,
} as never;

/** A paid account where each picture has a price and nothing else does. */
function drawnServiceFor(balance: number) {
  const parts = partsFor(
    { plan: 'starter', metering: false, grant: balance, purchased: 0 },
    { ...SETTINGS, picturesEnabled: true },
    (count) => count * PICTURE_PRICE,
  );
  return parts;
}

describe('a drawn video whose pictures cost more than the wallet holds', () => {
  it.each([
    ['nothing', 0, 0],
    ['less than one picture', PICTURE_PRICE / 2, 0],
    ['enough for the picture', PICTURE_PRICE, 1],
  ])('is made with %s in the wallet', async (_name, balance, pictures) => {
    const { service, store } = drawnServiceFor(balance);
    expect(await service.create(drawnRequest)).toMatchObject({ ok: true });
    expect(store.create).toHaveBeenCalledTimes(1);
    const saved = store.create.mock.calls[0]?.[0] as { spec: { units: { pictures: unknown[] } } };
    expect(saved.spec.units.pictures).toHaveLength(pictures);
  });

  it('is made again without the pictures when the wallet no longer covers them', async () => {
    const { service, store, lifecycle } = drawnServiceFor(PICTURE_PRICE / 2);
    lifecycle.require.mockResolvedValue({
      id: 'old',
      userId: 'user-1',
      status: 'FAILED',
      height: 720,
      captions: false,
      language: 'en',
      title: null,
      threadId: null,
      userMessageId: null,
      spec: {
        version: 1,
        look: 'DRAWN',
        best: false,
        storyboard: TEXT_BOARD,
        units: { shots: [], pictures: [], voice: null, music: null },
        vendorLines: {},
        voiceText: null,
        musicPrompt: null,
      },
      shots: [{ kind: 'PICTURE', sceneId: 's1', status: 'FAILED', fileId: null }],
    });
    await service.retry('user-1', 'old');
    const saved = store.create.mock.calls[0]?.[0] as { spec: { units: { pictures: unknown[] } } };
    expect(saved.spec.units.pictures).toHaveLength(0);
  });
});
