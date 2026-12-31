// The price rule fence in memory: what this image writes, refuses and leaves alone when a rule it does not have is
// on the row, or when the older rule is over. The same promises against a real PostgreSQL, with the previous
// release's own code beside it, are in deep-research-row-compat.postgres.spec.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DeepResearchPriceLineKey,
  DeepResearchSettleCause,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchAdmissionReason as Reason,
  DeepResearchSettlement as Settle,
  UserRole,
} from '@claw/shared-types';

import contract from '../../../generated/prisma/contract.json' with { type: 'json' };
import {
  DEEP_RESEARCH_CUTOVER_SETTING_KEY as CUTOVER,
  DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES,
  DEEP_RESEARCH_NO_FROZEN_TERMS,
} from '../constants/deep-research-price-policy.constants';
import {
  ask,
  buildHarness,
  DOLLAR,
  type Harness,
  type HarnessOptions,
  NOW,
  WALLET_SETTINGS,
} from './deep-research-allowance.fixture';

const LATER = new Date(NOW.getTime() + 5 * 60_000);
const V2 = Policy.ACCEPTED_LIMIT;
const START = 5n * DOLLAR;
// A later release: it has both rules. `limit: 5` proves a wallet job never takes one of the free slots.
const later = (options: HarnessOptions = {}): Harness =>
  buildHarness({
    plan: { limit: 5 },
    creditMicroUsd: START,
    implemented: [Policy.INCLUDED_OR_BOUGHT, V2],
    settings: WALLET_SETTINGS,
    ...options,
  });
const walletAsk = (
  requestId = 'job',
  confirmedPaid = true,
): ReturnType<typeof ask> & { pricePolicyVersion: number; budgetMicroUsd: number } => ({
  ...ask(requestId, confirmedPaid),
  pricePolicyVersion: V2,
  budgetMicroUsd: Number(DOLLAR),
});
const FACTS = {
  cause: DeepResearchSettleCause.DELIVERED,
  lines: [
    {
      key: DeepResearchPriceLineKey.BASE,
      usedCostMicroUsd: 300_000,
      ran: true,
      countedUnits: 1,
      doneUnits: 1,
    },
  ],
};
const end = (settlement: Settle, pricePolicyVersion?: number, requestId = 'job') => ({
  userId: 'u1',
  requestId,
  settlement,
  ...(settlement === Settle.CONSUME && pricePolicyVersion !== undefined ? FACTS : {}),
  ...(pricePolicyVersion === undefined ? {} : { pricePolicyVersion }),
});
const rowOf = (h: Harness): Harness['rows'][number] => h.rows.find((r) => r.requestId === 'job')!;

describe('what this image declares', () => {
  it('has only the older rules, so it can never write a wallet row', async () => {
    expect(DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES).toEqual([Policy.INCLUDED_OR_BOUGHT]);
    // Even with the admin switch on and a margin set.
    const h = buildHarness({
      plan: { limit: 1 },
      creditMicroUsd: START,
      settings: WALLET_SETTINGS,
    });

    const included = await h.service.admit({ ...ask('a', true), pricePolicyVersion: V2 }, NOW);
    const paid = await h.service.admit(walletAsk('b'), NOW);

    expect([included.outcome, paid.outcome]).toEqual([Outcome.INCLUDED, Outcome.PAID]);
    expect(h.rows.map((r) => [r.billing, r.pricePolicyVersion])).toEqual([
      ['INCLUDED', null],
      ['PAID', null],
    ]);
  });
});

describe('a wallet row says WALLET from its first insert', () => {
  it.each([
    [
      'the claim',
      (h: Harness): unknown => h.credit.charge.mockRejectedValueOnce(new Error('died')),
    ],
    [
      'the charge',
      (h: Harness): unknown => {
        const real = h.credit.charge.getMockImplementation();
        return h.credit.charge.mockImplementationOnce(async (input) => {
          await real?.(input);
          throw new Error('died');
        });
      },
    ],
  ])('after a crash right after %s', async (_step, die) => {
    const h = later();
    die(h);

    await expect(h.service.admit(walletAsk(), NOW)).rejects.toThrow('died');

    expect(rowOf(h)).toMatchObject({ billing: 'WALLET', state: 'PENDING', pricePolicyVersion: V2 });
    expect(h.usages).toHaveLength(0);
    await h.service.settle(end(Settle.RELEASE), LATER);
    expect(h.wallet.available).toBe(START);
  });

  it('after its limit was confirmed; asking for it writes nothing, and no included slot is taken', async () => {
    const h = later();

    const quote = await h.service.admit(walletAsk('job', false), NOW);
    expect(h.rows).toEqual([]);
    const paid = await h.service.admit(walletAsk(), NOW);

    expect([quote.outcome, paid.outcome]).toEqual([Outcome.NEEDS_CONSENT, Outcome.PAID]);
    expect(rowOf(h)).toMatchObject({ billing: 'WALLET', state: 'ACTIVE', pricePolicyVersion: V2 });
    expect(h.usages).toHaveLength(0);
  });

  it('never for a caller that does not name the rule: it gets the older one', async () => {
    const h = later();
    await h.service.admit(ask('job', true), NOW);
    expect(rowOf(h)).toMatchObject({ billing: 'INCLUDED', pricePolicyVersion: null });
  });
});

describe('settling a wallet row', () => {
  const admitted = async (options?: HarnessOptions): Promise<Harness> => {
    const h = later(options);
    await h.service.admit(walletAsk(), NOW);
    expect(h.wallet.available).toBe(START - DOLLAR);
    return h;
  };

  it('gives the whole charge back on RELEASE, once, with or without the version', async () => {
    const h = await admitted();
    const first = await h.service.settle(end(Settle.RELEASE), NOW);
    const again = await h.service.settle(end(Settle.RELEASE, V2), NOW);

    expect(first).toMatchObject({ applied: true, state: 'RELEASED', refundedMicroUsd: 1_000_000 });
    expect(again).toMatchObject({ applied: false, refundedMicroUsd: 1_000_000 });
    expect(h.wallet.available).toBe(START);
  });

  it.each([
    ['names no version', undefined],
    ['names the older version', Policy.INCLUDED_OR_BOUGHT],
  ])('refuses a CONSUME that %s before anything is written', async (_label, version) => {
    const h = await admitted();
    const before = structuredClone({ rows: h.rows, wallet: h.wallet });

    await expect(h.service.settle(end(Settle.CONSUME, version), NOW)).rejects.toMatchObject({
      status: 409,
      code: 'DEEP_RESEARCH_PRICE_POLICY_MISMATCH',
    });

    expect({ rows: h.rows, wallet: h.wallet }).toEqual(before);
    expect(await h.service.settle(end(Settle.CONSUME, V2), NOW)).toMatchObject({ applied: true });
  });

  it('refuses a CONSUME of an older row that names the newer version', async () => {
    const h = later();
    await h.service.admit(ask('job'), NOW);
    await expect(h.service.settle(end(Settle.CONSUME, V2), NOW)).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_PRICE_POLICY_MISMATCH',
    });
    expect(rowOf(h).state).toBe('ACTIVE');
    expect(await h.service.settle(end(Settle.CONSUME), NOW)).toMatchObject({ applied: true });
  });

  it.each([
    ['an unknown version', 9, 'PAID'],
    ['a wallet row with no version at all', null, 'WALLET'],
  ])('leaves %s owed, even when the caller names it', async (_label, version, billing) => {
    const h = await admitted();
    Object.assign(rowOf(h), { pricePolicyVersion: version, billing });
    const before = structuredClone(h.rows);

    await expect(
      h.service.settle(end(Settle.CONSUME, version ?? undefined), NOW),
    ).rejects.toMatchObject({ status: 409, code: 'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN' });

    expect(h.rows).toEqual(before);
    expect(h.wallet.available).toBe(START - DOLLAR);
  });
});

describe('a wallet job settled without its cause or its lines', () => {
  it('is refused before any write and stays owed, then settles once they are named', async () => {
    const h = later();
    await h.service.admit(walletAsk(), NOW);
    const before = structuredClone(h.rows);

    for (const missing of [{ cause: undefined }, { lines: undefined }]) {
      await expect(
        h.service.settle({ ...end(Settle.CONSUME, V2), spentMicroUsd: 1, ...missing }, NOW),
      ).rejects.toMatchObject({ status: 409, code: 'DEEP_RESEARCH_SETTLE_FACTS_MISSING' });
    }
    expect(h.rows).toEqual(before);

    await expect(h.service.settle(end(Settle.CONSUME, V2), NOW)).resolves.toMatchObject({
      applied: true,
    });
    expect(rowOf(h).state).toBe('CONSUMED');
  });
});

describe('answering a wallet request again', () => {
  it('uses the price and the cap stored on the row, not the settings of today', async () => {
    const h = later();
    await h.service.admit(walletAsk(), NOW);
    h.setSetting('auth.deepResearchOveragePriceMicroUsd', 9_000_000);
    h.setSetting('auth.deepResearchBudgetMarginBps', 5000);
    h.setSetting('auth.deepResearchGrossMarginBps', 9000);

    const again = await h.service.admit(walletAsk(), NOW);

    expect(again).toMatchObject({
      outcome: Outcome.PAID,
      priceMicroUsd: 1_000_000,
      maxCostMicroUsd: 750_000,
    });
    expect(h.credit.charge).toHaveBeenCalledTimes(1);
  });

  it('is refused to a caller that cannot run it, in every state, and changes nothing', async () => {
    for (const state of ['ACTIVE', 'QUOTED', 'RELEASED', 'PENDING'] as const) {
      const h = later();
      await h.service.admit(walletAsk(), NOW);
      rowOf(h).state = state;
      const before = structuredClone(h.rows);
      await expect(h.service.admit(ask('job', true), LATER)).rejects.toMatchObject({
        code: 'DEEP_RESEARCH_PRICE_POLICY_MISMATCH',
      });
      expect(h.rows).toEqual(before);
    }
  });

  it('starts a released request with none of the old terms', async () => {
    const h = later();
    await h.service.admit(walletAsk(), NOW);
    await h.service.settle(end(Settle.RELEASE), NOW);
    h.setSetting('auth.deepResearchGrossMarginBps', 5000);

    await h.service.admit(walletAsk(), NOW);

    expect(rowOf(h)).toMatchObject({
      attempt: 1,
      maxCostMicroUsd: 500_000n,
      refundedMicroUsd: null,
    });
  });
});

describe('after the cutover', () => {
  const closed = (options: HarnessOptions = {}): Harness => {
    const h = buildHarness({ plan: { limit: 5 }, creditMicroUsd: START, ...options });
    h.systemSettings.set(CUTOVER, '');
    return h;
  };

  it.each<[string, HarnessOptions, Record<string, unknown>]>([
    ['an included start', {}, {}],
    ['the flat price', { plan: { limit: 0 } }, { confirmedPaid: true }],
    ['a bought budget', {}, { confirmedPaid: true, budgetMicroUsd: 1_000_000 }],
    ['Free', { plan: { limit: 2, isDefault: true } }, {}],
    ['a trial', { plan: { isTrial: true }, freePlan: { limit: 2, isDefault: true } }, {}],
    ['a caller that names the newer rule', {}, { pricePolicyVersion: V2 }],
  ])('refuses %s and takes no slot, no money and no row', async (_label, options, extra) => {
    const h = closed(options);

    const answer = await h.service.admit({ ...ask('job'), ...extra }, NOW);

    expect(answer).toMatchObject({
      outcome: Outcome.REFUSED,
      reason: Reason.PLAN_UNREADABLE,
    });
    expect([h.rows, h.usages, h.wallet.available]).toEqual([[], [], START]);
  });

  it('refuses the confirmation of a price quoted before it', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: START });
    await h.service.admit(ask('first'), NOW);
    expect((await h.service.admit(ask('job'), NOW)).outcome).toBe(Outcome.NEEDS_CONSENT);
    h.systemSettings.set(CUTOVER, '2027-01-01');

    expect((await h.service.admit(ask('job', true), NOW)).outcome).toBe(Outcome.REFUSED);
    expect(h.wallet.available).toBe(START);
  });

  it('still answers and settles a job that was already running', async () => {
    const h = buildHarness({ plan: { limit: 1 }, creditMicroUsd: START });
    await h.service.admit(ask('job'), NOW);
    await h.service.admit(ask('paid', true), NOW);
    h.systemSettings.set(CUTOVER, 'x');

    expect((await h.service.admit(ask('job'), NOW)).outcome).toBe(Outcome.INCLUDED);
    expect(await h.service.settle(end(Settle.CONSUME), NOW)).toMatchObject({ state: 'CONSUMED' });
    expect(await h.service.settle(end(Settle.RELEASE, undefined, 'paid'), NOW)).toMatchObject({
      refundedMicroUsd: 1_000_000,
    });
    expect(h.wallet.available).toBe(START);
  });

  it('keeps the administrator path, which counts and charges nothing', async () => {
    const h = closed({ role: UserRole.ADMIN });
    expect((await h.service.admit(ask('job'), NOW)).outcome).toBe(Outcome.EXEMPT);
  });

  it('opens a caller of the newer rule on an image that has it', async () => {
    const h = closed({
      implemented: [Policy.INCLUDED_OR_BOUGHT, V2],
      settings: WALLET_SETTINGS,
    });
    expect((await h.service.admit(walletAsk(), NOW)).outcome).toBe(Outcome.PAID);
    expect((await h.service.admit(ask('other'), NOW)).outcome).toBe(Outcome.REFUSED);
  });

  it('shows the page the same answer', async () => {
    expect((await closed().service.snapshot('u1', NOW)).blockedBy).toBe(Reason.PLAN_UNREADABLE);
  });
});

describe('the table', () => {
  it('empties every term column on a new attempt', () => {
    // The declaration order of the model's columns; the emitted contract.json sorts them.
    const schema = readFileSync('prisma/contract.prisma', 'utf8');
    const block = /^ *model DeepResearchAdmission \{(.*?)^ *\}/msu.exec(schema)?.[1] ?? '';
    const columns = contract.domain.namespaces.public.models.DeepResearchAdmission.fields;
    const model = [...block.matchAll(/^\s+(\w+)\s/gmu)]
      .map((match) => match[1] ?? '')
      .filter((name) => Object.hasOwn(columns, name));
    expect(model).toHaveLength(Object.keys(columns).length);
    const first = model.indexOf('pricePolicyVersion');
    expect(first).toBeGreaterThan(0);
    // The term columns are the ones after the version: the list and the table cannot drift apart.
    expect(Object.keys(DEEP_RESEARCH_NO_FROZEN_TERMS)).toEqual(model.slice(first + 1));
  });

  it('is never list-read with its billing: one row an older image cannot read would fail the whole list', () => {
    const root = join(__dirname, '..', '..', '..');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own source tree
    const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !/generated|__tests__|\.spec\.ts$/u.test(file))
      .filter((file) => {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- files of this service's own source tree
        const source = readFileSync(join(root, file), 'utf8');
        const lists = source.match(
          /deepResearchAdmission\s*\.\s*(?:findMany|findFirst|groupBy)\b[^;]*;/gu,
        );
        const relation = /deepResearchAdmissions\s*:\s*(?:true|\{)/u.test(source);
        const raw = /(?:FROM|JOIN)\s+"?deep_research_admissions"?/iu.test(source);
        return (
          (lists ?? []).some((call) => !/select\s*:/u.test(call) || /billing/u.test(call)) ||
          relation ||
          raw
        );
      });
    expect(offenders).toEqual([]);
  });
});
