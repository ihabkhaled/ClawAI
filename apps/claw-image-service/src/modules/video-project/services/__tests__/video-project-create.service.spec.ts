import { ContentSafetyService } from '../../../content-safety/services/content-safety.service';
import {
  contentSafetyStub,
  fakeJudge,
  NEUTRAL_ANSWER,
  safetySettingsStub,
} from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { VideoProjectCreateService } from '../video-project-create.service';

const NOW = new Date('2026-12-24T12:00:00.000Z');

const SETTINGS = {
  projectsEnabled: true,
  filmedEnabled: true,
  drawnEnabled: true,
  shapes: { landscape: true, portrait: true, square: true },
  maxSeconds: 60,
  maxShots: 12,
  maxPicturesPerVideo: 4,
  picturesEnabled: true,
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

const MOTION_BOARD = {
  version: 1,
  shape: '16:9',
  height: 720,
  fps: 30,
  style: 'clean',
  language: 'en',
  scenes: [
    { id: 's1', seconds: 4, kind: 'title', heading: 'Foxes', move: 'fade', say: 'Hello foxes' },
    { id: 's2', seconds: 4, kind: 'end', heading: 'Thanks', move: 'none' },
  ],
  captions: true,
};

const request = (overrides: Record<string, unknown> = {}) =>
  ({
    userId: 'user-1',
    idempotencyKey: 'chat:m1:DRAWN',
    look: 'DRAWN',
    bestQuality: false,
    language: 'en',
    shape: '16:9',
    seconds: 8,
    voice: true,
    music: true,
    captions: true,
    storyboard: MOTION_BOARD,
    ...overrides,
  }) as never;

interface Parts {
  free?: boolean;
  engine?: boolean;
  safety?: { assertAllowed: (request: unknown) => Promise<void> };
  usedThisMonth?: number;
}

function build(parts: Parts = {}) {
  const store = {
    create: vi.fn(async (data: Record<string, unknown>) => ({
      id: 'p1',
      status: 'DRAFT',
      shots: data['shots'],
      ...data,
    })),
    countFreeSince: vi.fn(async () => parts.usedThisMonth ?? 0),
    platformSpendMicroSince: vi.fn(async () => 0),
  };
  const money = {
    quote: vi.fn(async (_input: unknown) => ({
      ok: true,
      priceMicroUsd: 0,
      lines: [] as Array<{ ref: string; chargeMicroUsd: number }>,
    })),
    account: vi.fn(async () => ({ isFreePlan: parts.free ?? true, canBuy: false })),
  };
  const compose = {
    capabilities: vi.fn(async () => ({ enabled: parts.engine ?? true, maxWaitMs: 1 })),
  };
  const lifecycle = {
    start: vi.fn(async () => ({ status: 'queued' })),
    view: vi.fn(async () => ({ status: 'awaitingStart' })),
  };
  const planGate = {
    assertTrialLive: vi.fn(async () => undefined),
    assertCanGenerate: vi.fn(async (_userId: string) => undefined),
  };
  const safety = parts.safety ?? contentSafetyStub();
  const voiceMaker = { available: vi.fn(() => true) };
  const musicMaker = { available: vi.fn(() => true) };
  const service = new VideoProjectCreateService(
    store as never,
    { read: () => SETTINGS } as never,
    money as never,
    compose as never,
    () => NOW,
    lifecycle as never,
    planGate as never,
    safety as never,
    voiceMaker as never,
    musicMaker as never,
  );
  return { service, store, money, compose, lifecycle, safety, planGate };
}

describe('VideoProjectCreateService, the Free drawn video', () => {
  it('makes the monthly video: platform-paid, silent, with the end card, and never touches a wallet', async () => {
    const { service, store, money, lifecycle } = build();
    const result = await service.create(request());
    expect(result).toMatchObject({ ok: true, projectId: 'p1' });
    const data = store.create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(data).toMatchObject({
      payer: 'PLAN_FREE_COUNT',
      endCard: true,
      quotedMicroUsd: 0,
      kind: 'DRAWN',
    });
    // Silent: no spoken line was kept and no voice or music row was bought.
    expect(JSON.stringify(data['spec'])).not.toContain('Hello foxes');
    const rows = data['shots'] as Array<{ kind: string }>;
    expect(rows.map((row) => row.kind)).not.toContain('VOICE');
    expect(rows.map((row) => row.kind)).not.toContain('MUSIC');
    // A drawn plan prices no filmed seconds, so the +20% (it applies to videoSeconds) cannot land on it.
    expect(money.quote).toHaveBeenCalledWith({
      userId: 'user-1',
      units: { shots: [], pictures: [], voice: null, music: null },
    });
    // Free starts at once.
    expect(lifecycle.start).toHaveBeenCalledWith('user-1', 'p1');
  });

  it('gives one such video a month and says so on the second', async () => {
    const { service, store } = build({ usedThisMonth: 1 });
    expect(await service.create(request())).toMatchObject({
      ok: false,
      refusal: { code: 'FREE_USED' },
    });
    expect(store.create).not.toHaveBeenCalled();
  });

  const unspoken = {
    ...MOTION_BOARD,
    scenes: MOTION_BOARD.scenes.map(({ say: _say, ...scene }) => scene),
  };
  const stored = (store: ReturnType<typeof build>['store']) =>
    store.create.mock.calls[0]?.[0] as {
      shots: Array<{ kind: string }>;
      spec: { voiceText: string | null; units: { voice: unknown }; voiceNotice?: string };
    };

  it('says a paid video has no voice when the story has no spoken line, with no voice step', async () => {
    const { service, store } = build({ free: false });

    await service.create(request({ storyboard: unspoken }));

    expect(stored(store).shots.filter((row) => row.kind === 'VOICE')).toHaveLength(0);
    expect(stored(store).spec).toMatchObject({ voiceText: null, voiceNotice: 'voiceNotMade' });
  });

  it('says a voice is not in the Free video, also when the chat sent no spoken line', async () => {
    for (const storyboard of [MOTION_BOARD, unspoken]) {
      const { service, store } = build();
      await service.create(request({ storyboard }));
      expect(stored(store).spec.voiceNotice).toBe('voiceNotInFreeVideo');
    }
    const { service, store } = build();
    await service.create(request({ voice: false }));
    expect(stored(store).spec.voiceNotice).toBeUndefined();
  });

  it('accepts a storyboard of the release before this one, with no icon and no say', async () => {
    const { service, store } = build({ free: false });

    const result = await service.create(request({ voice: false, storyboard: unspoken }));

    expect(result).toMatchObject({ ok: true });
    expect(stored(store).spec.voiceNotice).toBeUndefined();
  });

  it('refuses a filmed video on a Free plan so the chat can offer the drawn one', async () => {
    const { service, store } = build();
    const filmed = {
      version: 1,
      kind: 'filmed',
      language: 'en',
      shape: '16:9',
      shots: [{ id: 'a', seconds: 5, prompt: 'a fox' }],
    };
    expect(
      await service.create(request({ look: 'FILMED', storyboard: filmed, seconds: 5 })),
    ).toMatchObject({
      ok: false,
      refusal: { code: 'FREE_NOT_ALLOWED' },
    });
    expect(store.create).not.toHaveBeenCalled();
  });

  it('says the engine is unavailable and uses no monthly place', async () => {
    const { service, store, money } = build({ engine: false });
    expect(await service.create(request())).toMatchObject({
      ok: false,
      refusal: { code: 'NOT_AVAILABLE' },
    });
    expect(store.countFreeSince).not.toHaveBeenCalled();
    expect(store.create).not.toHaveBeenCalled();
    expect(money.quote).not.toHaveBeenCalled();
  });
});

/** The real shared gate over a fake judge, so the whole path from storyboard to refusal is the real one. */
function gateWith(answer: Parameters<typeof fakeJudge>[0]) {
  const judge = fakeJudge(answer);
  const metrics = { record: vi.fn(), recordCost: vi.fn() };
  const gate = new ContentSafetyService(judge, safetySettingsStub(), metrics as never);
  return { judge, gate };
}

const filmedWithNarration = (heading: string) => ({
  version: 1,
  kind: 'filmed',
  language: 'en',
  shape: '16:9',
  shots: [{ id: 'a', seconds: 5, prompt: 'a fox runs in a field', say: heading }],
});
const filmedRequest = (heading: string) =>
  request({
    look: 'FILMED',
    storyboard: filmedWithNarration(heading),
    seconds: 5,
    voice: true,
    music: true,
    requestText: 'make a short video about a fox',
  });

describe('VideoProjectCreateService, the shared content gate (rule 78 item 10)', () => {
  const paid = (safety: unknown) => {
    const parts = build({ free: false, safety: safety as never });
    parts.money.account.mockResolvedValue({ isFreePlan: false, canBuy: true });
    return parts;
  };

  it('refuses a refused story before any price, hold or row: nothing is charged', async () => {
    const { gate, judge } = gateWith({
      answered: true,
      minor: 0.9,
      realPersonSexual: 0,
      costMicroUsd: 0,
    });
    const parts = paid(gate);
    await expect(parts.service.create(filmedRequest('Plain narration text'))).rejects.toMatchObject(
      {
        status: 422,
        code: 'CONTENT_NOT_ALLOWED',
      },
    );
    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(parts.money.quote).not.toHaveBeenCalled();
    expect(parts.store.create).not.toHaveBeenCalled();
    expect(parts.lifecycle.start).not.toHaveBeenCalled();
  });

  it('refuses, and charges nothing, when the judge is silent', async () => {
    const { gate } = gateWith({ answered: false, reason: 'timeout' });
    const parts = paid(gate);
    await expect(parts.service.create(filmedRequest('Plain narration text'))).rejects.toMatchObject(
      {
        status: 503,
        code: 'CONTENT_CHECK_UNAVAILABLE',
      },
    );
    expect(parts.money.quote).not.toHaveBeenCalled();
    expect(parts.store.create).not.toHaveBeenCalled();
  });

  it('puts the user words, the scene, the narration and the music prompt in front of the judge', async () => {
    const { gate, judge } = gateWith(NEUTRAL_ANSWER);
    const parts = paid(gate);
    await parts.service.create(filmedRequest('Narration line one'));
    const seen = judge.judge.mock.calls[0]?.[0].texts.join('\n') ?? '';
    expect(seen).toContain('make a short video about a fox');
    expect(seen).toContain('a fox runs in a field');
    expect(seen).toContain('Narration line one');
    expect(parts.store.create).toHaveBeenCalledTimes(1);
  });

  it('catches a refused narration that sits in a harmless scene', async () => {
    const { gate, judge } = gateWith(NEUTRAL_ANSWER);
    judge.judge.mockImplementation(async (input) =>
      input.texts.some((text) => text.includes('Refused narration marker'))
        ? { answered: true, minor: 0, realPersonSexual: 0.95, costMicroUsd: 0 }
        : NEUTRAL_ANSWER,
    );
    const parts = paid(gate);
    await expect(
      parts.service.create(filmedRequest('Refused narration marker')),
    ).rejects.toMatchObject({
      code: 'CONTENT_NOT_ALLOWED',
    });
    expect(parts.store.create).not.toHaveBeenCalled();
  });

  it('checks a changed scene again, and a repeat of the same story for free', async () => {
    const { gate, judge } = gateWith(NEUTRAL_ANSWER);
    const parts = paid(gate);
    await parts.service.create(filmedRequest('First narration'));
    await parts.service.create(filmedRequest('First narration'));
    expect(judge.judge).toHaveBeenCalledTimes(1);
    await parts.service.create(filmedRequest('A changed narration'));
    expect(judge.judge).toHaveBeenCalledTimes(2);
  });

  it('puts a drawn video, also the Free one, through the same gate', async () => {
    const parts = build({ free: true });
    await parts.service.create(request());
    expect(parts.safety.assertAllowed).toHaveBeenCalledTimes(1);
    expect(parts.safety.assertAllowed).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'video_project', onNoAnswer: 'REFUSE', userId: 'user-1' }),
    );
  });
});

describe('VideoProjectCreateService, the price', () => {
  const filmed = {
    version: 1,
    kind: 'filmed',
    language: 'en',
    shape: '16:9',
    shots: [
      { id: 'a', seconds: 5, prompt: 'a fox runs' },
      { id: 'b', seconds: 5, prompt: 'a fox sleeps' },
    ],
  };

  it('stores and shows exactly what auth quoted, so the margin is never added a second time', async () => {
    const parts = build({ free: false });
    parts.money.account.mockResolvedValue({ isFreePlan: false, canBuy: true });
    parts.money.quote.mockImplementation(async () => ({
      ok: true,
      priceMicroUsd: 1_200_000,
      lines: [
        { ref: 'a', chargeMicroUsd: 600_000 },
        { ref: 'b', chargeMicroUsd: 600_000 },
      ],
    }));
    const result = await parts.service.create(
      request({ look: 'FILMED', storyboard: filmed, seconds: 10, voice: false, music: false }),
    );
    expect(result).toMatchObject({ ok: true });
    const data = parts.store.create.mock.calls[0]?.[0] as unknown as {
      quotedMicroUsd: number;
      payer: string;
      shots: Array<{ quotedMicroUsd: number }>;
    };
    expect(data.quotedMicroUsd).toBe(1_200_000);
    expect(data.shots.map((row) => row.quotedMicroUsd)).toEqual([600_000, 600_000]);
    expect(data.payer).toBe('CREDIT');
    // Above $1: the card waits for the user's Start, nothing starts by itself.
    expect(parts.lifecycle.start).not.toHaveBeenCalled();
  });

  it.each([
    ['starts a cheap video at once', {}, 1],
    ['waits for Start when asked to, however cheap', { confirmFirst: true }, 0],
    ['waits for Start when the caller has stopped waiting', { startBy: NOW.getTime() - 1 }, 0],
    ['starts within the caller wait', { startBy: NOW.getTime() + 1_000 }, 1],
  ])('%s', async (_name, asked, starts) => {
    const parts = build({ free: false });
    parts.money.account.mockResolvedValue({ isFreePlan: false, canBuy: true });
    parts.money.quote.mockImplementation(async () => ({
      ok: true,
      priceMicroUsd: 1_000,
      lines: [
        { ref: 'a', chargeMicroUsd: 500 },
        { ref: 'b', chargeMicroUsd: 500 },
      ],
    }));

    await parts.service.create(
      request({ look: 'FILMED', storyboard: filmed, seconds: 10, voice: false, ...asked }),
    );

    expect(parts.lifecycle.start).toHaveBeenCalledTimes(starts);
  });
});

describe('VideoProjectCreateService, the plan, checked here and not only in chat', () => {
  const filmed = {
    version: 1,
    kind: 'filmed',
    language: 'en',
    shape: '16:9',
    shots: [{ id: 'a', seconds: 5, prompt: 'a fox runs' }],
  };

  it('a Free account never gets a filmed video, and the plan gate is not asked for it', async () => {
    const parts = build({ free: true });
    const result = await parts.service.create(
      request({ look: 'FILMED', storyboard: filmed, seconds: 5, voice: false, music: false }),
    );
    expect(result).toMatchObject({ ok: false, refusal: { code: 'FREE_NOT_ALLOWED' } });
    expect(parts.store.create).not.toHaveBeenCalled();
  });

  it('makes nothing, not even the free drawn video, for an account whose trial is over', async () => {
    const parts = build({ free: true });
    parts.planGate.assertTrialLive.mockRejectedValueOnce(new Error('PLAN_TRIAL_EXPIRED'));
    await expect(parts.service.create(request())).rejects.toThrow('PLAN_TRIAL_EXPIRED');
    expect(parts.store.create).not.toHaveBeenCalled();
  });

  it('a Free account gets the drawn one without the media plan feature', async () => {
    const parts = build({ free: true });
    expect(await parts.service.create(request())).toMatchObject({ ok: true });
    expect(parts.planGate.assertCanGenerate).not.toHaveBeenCalled();
  });

  it('a paid account is checked for the media plan feature on a direct call, and refused with 403 without it', async () => {
    const parts = build({ free: false });
    parts.money.account.mockResolvedValue({ isFreePlan: false, canBuy: true });
    parts.planGate.assertCanGenerate.mockRejectedValueOnce(
      Object.assign(new Error('Feature not available on your plan'), { status: 403 }),
    );
    await expect(
      parts.service.create(
        request({ look: 'FILMED', storyboard: filmed, seconds: 5, voice: false, music: false }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(parts.planGate.assertCanGenerate).toHaveBeenCalledWith('user-1');
    expect(parts.money.quote).not.toHaveBeenCalled();
    expect(parts.store.create).not.toHaveBeenCalled();
  });

  it('refuses to guess when the account cannot be read', async () => {
    const parts = build();
    parts.money.account.mockRejectedValue(new Error('down'));
    expect(await parts.service.create(request())).toMatchObject({
      ok: false,
      refusal: { code: 'MONEY_UNAVAILABLE' },
    });
  });
});

describe('VideoProjectCreateService, a retry', () => {
  const board = {
    ...MOTION_BOARD,
    scenes: [{ id: 'p', seconds: 4, kind: 'text', body: 'Foxes', move: 'fade' }],
  };
  const keptPicture = (vendorCalledAt: Date | null) => ({
    kind: 'PICTURE',
    sceneId: 'p',
    status: 'SETTLED',
    vendorCalledAt,
    outputFileId: 'pic-file',
    outputBytes: 0,
    outputMs: 0,
    keepUntil: new Date(NOW.getTime() + 86_400_000),
  });

  async function retryOf(source: Record<string, unknown>) {
    const parts = build({ free: false });
    parts.money.account.mockResolvedValue({ isFreePlan: false, canBuy: true });
    Object.assign(parts.lifecycle, {
      require: vi.fn(async () => ({
        id: 'old',
        userId: 'user-1',
        status: 'FAILED',
        height: 720,
        captions: false,
        language: 'en',
        title: null,
        refundedMicroUsd: 0,
        spec: {
          version: 1,
          look: 'DRAWN',
          best: false,
          storyboard: board,
          // A project that reused every picture bought none itself.
          units: { shots: [], pictures: [], voice: null, music: null },
          vendorLines: {},
          voiceText: null,
          musicPrompt: null,
        },
        ...source,
      })),
    });
    await parts.service.retry('user-1', 'old');
    const data = parts.store.create.mock.calls[0]?.[0] as Record<string, unknown>;
    return data['shots'] as Array<{ kind: string; reused?: unknown }>;
  }

  it('makes a project of the release before this one again, its voice included and no notice', async () => {
    const rows = await retryOf({
      spec: {
        version: 1,
        look: 'DRAWN',
        best: false,
        storyboard: { ...board, scenes: [{ ...board.scenes[0], say: 'Foxes' }] },
        units: { shots: [], pictures: [], voice: null, music: null },
        vendorLines: {},
        voiceText: 'Foxes',
        musicPrompt: null,
      },
      shots: [],
    });
    expect(rows.map((row) => row.kind)).toContain('VOICE');
  });

  it('keeps the pictures of a project that had reused all of them', async () => {
    const rows = await retryOf({ shots: [keptPicture(null)] });
    expect(rows).toMatchObject([{ kind: 'PICTURE', reused: { outputFileId: 'pic-file' } }]);
  });

  it('does not hand on, for free, what a refunded project had paid for', async () => {
    const rows = await retryOf({ shots: [keptPicture(NOW)], refundedMicroUsd: 24_000 });
    expect(rows.map((row) => row.kind)).toEqual(['PICTURE']);
    expect(rows[0]?.reused).toBeUndefined();
  });
});

describe('VideoProjectCreateService, asked before the story is written', () => {
  const ask = (overrides: Record<string, unknown> = {}) =>
    ({
      userId: 'user-1',
      look: 'FILMED',
      shape: '16:9',
      seconds: 8,
      longestSeconds: 60,
      voice: true,
      music: false,
      ...overrides,
    }) as never;

  /** A paid account with this much to spend, and clips that cost 100 000 micro-USD a second. */
  const paid = (availableMicroUsd: number) => {
    const parts = build({ free: false });
    parts.money.account.mockResolvedValue({
      isFreePlan: false,
      canBuy: availableMicroUsd > 0,
      availableMicroUsd,
    } as never);
    parts.money.quote.mockImplementation(async (input) => {
      const { units } = input as { units: { shots: Array<{ seconds: number }> } };
      const seconds = units.shots.reduce((sum, shot) => sum + shot.seconds, 0);
      return { ok: true, priceMicroUsd: seconds * 100_000, lines: [] };
    });
    return parts;
  };

  it('refuses filmed video on Free before any price', async () => {
    const { service, money } = build();
    expect(await service.preflight(ask())).toMatchObject({
      refusal: { code: 'FREE_NOT_ALLOWED' },
    });
    expect(money.quote).not.toHaveBeenCalled();
  });

  it('refuses when the credit does not cover even the clips asked for', async () => {
    const { service } = paid(500_000);
    expect(await service.preflight(ask())).toMatchObject({
      refusal: { code: 'NO_CREDIT', params: { priceMicroUsd: 800_000 } },
    });
  });

  it('keeps the story off the user model while the longest video is not covered', async () => {
    const { service } = paid(1_000_000);
    expect(await service.preflight(ask())).toEqual({ ownWriter: false });
  });

  it('lets the user model write when the longest video is covered, and saves nothing', async () => {
    const { service, store, lifecycle } = paid(6_000_000);
    expect(await service.preflight(ask())).toEqual({ ownWriter: true });
    expect(store.create).not.toHaveBeenCalled();
    expect(lifecycle.start).not.toHaveBeenCalled();
  });

  it('says the free video of the month is used before a story is paid for', async () => {
    const { service } = build({ usedThisMonth: 1 });
    const answer = await service.preflight(ask({ look: 'DRAWN', longestSeconds: 8 }));
    expect(answer).toMatchObject({ refusal: { code: 'FREE_USED' } });
  });
});

describe('VideoProjectCreateService, the lookup after a create that got no answer', () => {
  it("names the caller's project for that key, or says there is none", async () => {
    const { service, store } = build();
    const findByKey = vi.fn(async (_userId: string, key: string) =>
      key === 'made' ? { id: 'project-9' } : null,
    );
    Object.assign(store, { findByKey });

    await expect(service.findByKey('user-1', 'made')).resolves.toEqual({ projectId: 'project-9' });
    await expect(service.findByKey('user-1', 'lost')).resolves.toEqual({});
    expect(findByKey).toHaveBeenCalledWith('user-1', 'made');
  });
});
