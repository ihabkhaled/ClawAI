// Enhance is priced per token and chat-service settles its hold. When auth cannot take the money
// then, the user already has the answer: it must be collected later, and never twice. The real
// Enhance service, repository and chat client, the owed-charge collector and PaygMeter run here;
// chat's route, auth's credit routes and the database are fakes.

import { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { EnhanceModelClient } from '../../enhance/clients/enhance-model.client';
import { EnhanceRepository } from '../../enhance/repositories/enhance.repository';
import { EnhanceService } from '../../enhance/services/enhance.service';
import { FakeAuthCredit } from '../../highlights/billing/__tests__/helpers/fake-auth-credit.helper';
import { LiveOwedCollectManager } from '../managers/live-owed-collect.manager';
import { LiveOwedPricingManager } from '../managers/live-owed-pricing.manager';
import { LiveBillingRepository } from '../repositories/live-billing.repository';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import { LiveOwedCollectorService } from '../services/live-owed-collector.service';
import { FakeLiveMoneyDb } from './support/fake-live-money-db';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth.test',
      CHAT_SERVICE_URL: 'http://chat.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));
vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpRequest: vi.fn(),
}));

const PROMPT_TOKENS = 400;
const OUTPUT_TOKENS = 100;
const price = (prompt: number, output: number): number => prompt + output * 4;
const PRICE = price(PROMPT_TOKENS, OUTPUT_TOKENS);
const MINUTE = 60_000;

const event = {
  id: 'e1',
  runId: 'r1',
  version: 1,
  startAt: 1n,
  endAt: 2n,
  title: 'Launch',
  body: 'They launched a product.',
  evidence: [],
};

/** auth prices a token call from its counts; the shared fake only knows stated amounts. */
function tokenPriced(auth: FakeAuthCredit, sent: Array<Record<string, unknown>>) {
  return async (url: string, init: { body: string }): Promise<Response> => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    sent.push({ path: new URL(url).pathname, ...body });
    const usage = body['usage'] as { promptTokens: number; completionTokens: number } | undefined;
    if (body['fixedCostMicroUsd'] === undefined && url.endsWith('/reserve')) {
      const prompt = body['promptTokens'] as number;
      body['fixedCostMicroUsd'] = price(prompt, body['requestedMaxOutputTokens'] as number);
    }
    if (body['fixedCostMicroUsd'] === undefined && url.endsWith('/finalize') && usage) {
      body['fixedCostMicroUsd'] = price(usage.promptTokens, usage.completionTokens);
    }
    return auth.fetch(url, { body: JSON.stringify(body) });
  };
}

function world() {
  const db = new FakeLiveMoneyDb();
  const auth = new FakeAuthCredit();
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', tokenPriced(auth, sent));
  const prisma = db.asPrisma();
  const meter = new PaygMeter({ authServiceUrl: 'http://auth.test', interServiceToken: 'token' });
  const chat = { disclosesCost: false };
  // chat-service `generate`: hold, answer, finalize; the cost only when it settled and is shown.
  vi.mocked(httpRequest).mockImplementation(async (options) => {
    const body = options.body as Record<string, string>;
    const hold = await meter.reserve({
      userId: String(body['userId']),
      requestId: String(body['requestId']),
      provider: String(body['provider']),
      model: String(body['model']),
      surface: PaygSurface.LIVE_ENHANCE,
      promptTokens: PROMPT_TOKENS,
      requestedMaxOutputTokens: 800,
    });
    const outcome = await meter.finalize(hold, {
      promptTokens: PROMPT_TOKENS,
      completionTokens: OUTPUT_TOKENS,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
    return {
      ok: true,
      status: 200,
      data: {
        content: 'Clearer.',
        provider: body['provider'],
        model: body['model'],
        inputTokens: PROMPT_TOKENS,
        outputTokens: OUTPUT_TOKENS,
        ...(chat.disclosesCost && outcome?.settled === true ? { costMicroUsd: PRICE } : {}),
      },
    } as never;
  });
  const service = new EnhanceService(
    new EnhanceRepository(prisma),
    { findSessionCoveringEvent: async () => ({ id: 's1' }) } as never,
    {
      findRates: async () => ({ inputPerMillionMicroUsd: 1, outputPerMillionMicroUsd: 4 }),
    } as never,
    new EnhanceModelClient(),
    { active: async () => ({ version: 7 }) } as never,
    { requireNewWork: async () => ({}) } as never,
  );
  Object.assign(prisma, {
    liveFeedEvent: { findUnique: async () => event },
  });
  const owed = new LiveOwedChargeRepository(prisma);
  const debits = {
    debits: vi.fn(
      async (
        userId: string,
        _since: Date,
        groups: Array<{ key: string; requestIds: string[] }>,
      ) => {
        if (auth.down) return null;
        return new Map(
          groups.map((group) => [
            group.key,
            auth.holds
              .filter((hold) => hold.userId === userId && group.requestIds.includes(hold.requestId))
              .reduce((total, hold) => total + hold.chargedMicroUsd, 0),
          ]),
        );
      },
    ),
  };
  const collect = new LiveOwedCollectManager(
    owed,
    new LiveOwedPricingManager({} as never, {} as never, new LiveBillingRepository(prisma), owed),
    meter,
    debits as never,
  );
  const collector = (): LiveOwedCollectorService => new LiveOwedCollectorService(owed, collect);
  const enhance = (): Promise<unknown> =>
    service.enhance('user1', 'e1', { modelId: 'openai/gpt-x', confirm: true }, 'client-key-1');
  /** Runs the collector every `step` for `count` steps. */
  const run = async (count: number, step = 10 * MINUTE): Promise<void> => {
    for (let index = 0; index < count; index += 1) {
      vi.advanceTimersByTime(step);
      await collector().tick(new Date());
    }
  };
  return { db, auth, sent, chat, enhance, run, collector, debits };
}

describe('a delivered Enhance answer is charged once, even through an outage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('collects the call whose finalize failed and whose hold auth then released', async () => {
    const { db, auth, enhance, run } = world();
    auth.failFinalize = 1;

    await expect(enhance()).resolves.toMatchObject({ confirmed: true, body: 'Clearer.' });
    expect(auth.paidMicroUsd()).toBe(0);
    auth.sweep();
    auth.down = true;
    await run(48, 60 * MINUTE);
    auth.down = false;
    await run(24, 60 * MINUTE);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it("settles chat's own hold when it is still open, without taking a second one", async () => {
    const { auth, enhance, run } = world();
    auth.failFinalize = 1;
    await enhance();

    await run(3);

    expect(auth.holds).toHaveLength(1);
    expect(auth.paidMicroUsd()).toBe(PRICE);
  });

  it('takes the new hold as a token call, never as a fixed price', async () => {
    const { auth, sent, enhance, run } = world();
    auth.failFinalize = 1;
    await enhance();
    auth.sweep();
    sent.length = 0;

    await run(6);

    expect(sent.find((call) => String(call['path']).endsWith('/reserve'))).toEqual(
      expect.objectContaining({
        surface: PaygSurface.LIVE_ENHANCE,
        provider: 'openai',
        model: 'gpt-x',
        promptTokens: PROMPT_TOKENS,
        requestedMaxOutputTokens: OUTPUT_TOKENS,
      }),
    );
    expect(sent.some((call) => call['fixedCostMicroUsd'] !== undefined)).toBe(false);
  });

  it('never charges twice when chat charged but showed no cost (a subscriber)', async () => {
    const { db, auth, enhance, run } = world();
    await enhance();

    await run(48, 60 * MINUTE);

    expect(auth.holds).toHaveLength(1);
    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('owes nothing when chat confirmed the charge', async () => {
    const { db, chat, enhance } = world();
    chat.disclosesCost = true;

    await expect(enhance()).resolves.toMatchObject({ costMicroUsd: PRICE });

    expect(db.owed).toEqual([]);
  });

  it('takes no hold while the wallet record cannot be read', async () => {
    const { db, auth, enhance, run, debits } = world();
    auth.failFinalize = 1;
    await enhance();
    auth.sweep();
    debits.debits.mockResolvedValue(null);

    await run(24, 60 * MINUTE);

    expect(auth.holds).toHaveLength(1);
    expect(db.owed[0]?.['settledAt']).toBeNull();
  });

  it('takes nothing from a user auth does not meter', async () => {
    const { db, auth, enhance, run } = world();
    auth.unmetered = true;
    await enhance();

    await run(6);

    expect(auth.holds).toHaveLength(0);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'WAIVED' })]);
  });

  it('charges once when two replicas collect at the same moment', async () => {
    const { auth, enhance, run, collector } = world();
    auth.failFinalize = 1;
    await enhance();
    auth.sweep();
    await run(1);
    vi.advanceTimersByTime(60 * MINUTE);

    await Promise.all([collector().tick(new Date()), collector().tick(new Date())]);
    await run(6);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(auth.holds).toHaveLength(2);
  });

  it('does not owe or charge again when the same request is replayed', async () => {
    const { db, auth, enhance, run } = world();
    auth.failFinalize = 1;
    await enhance();
    await expect(enhance()).resolves.toMatchObject({ replayed: true });

    await run(6);

    expect(db.owed).toHaveLength(1);
    expect(auth.paidMicroUsd()).toBe(PRICE);
  });
});
