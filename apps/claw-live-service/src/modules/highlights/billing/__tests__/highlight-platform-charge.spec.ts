// ADR-303: the platform steps of the quality wave are charged at their real reported cost, through the
// fixed-charge path, held to the quote. The real billing classes and the real PaygMeter over a fake
// database and a fake auth, so every figure below is what the wallet would really move.
import { HighlightAspect, ModelCostClass, PaygSurface } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightPlatformChargeCategory as Step } from '../../contracts/enums/highlight-platform-charge-category.enum';
import type { HighlightEstimateInput } from '../../contracts/types/highlight-charge.types';
import type { HighlightPlatformWork } from '../../contracts/types/highlight-platform-charge.types';
import type {
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';
import { highlightSweepShare } from '../../contracts/utilities/highlight-platform-calls.utility';
import {
  highlightPlatformChargeKey,
  highlightPlatformChargeKeyPrefix,
} from '../../contracts/utilities/highlight-platform-charge.utility';
import { HighlightMeterUnavailableError } from '../errors/highlight-meter-unavailable.error';
import { HighlightPlatformChargeService } from '../services/highlight-platform-charge.service';
import { highlightDebitGroups } from '../utilities/highlight-wallet-groups.utility';
import { highlightWithRetries } from '../utilities/highlight-estimate.utility';
import {
  highlightPlatformLines,
  highlightPlatformQuote,
  sumHighlightPlatformLines,
} from '../utilities/highlight-platform-estimate.utility';
import {
  highlightPlatformChargeLine,
  highlightPlatformDueMicroUsd,
} from '../utilities/highlight-platform-charge-line.utility';
import { highlightBillingHarness } from './helpers/highlight-billing-harness.helper';

function rate(input: number, output: number, overrides: Partial<HighlightModelRate> = {}) {
  return {
    rates: {
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      costClass: ModelCostClass.STANDARD,
    },
    isPriced: true,
    isFallbackRate: false,
    ...overrides,
  } as unknown as HighlightModelRate;
}

const LEAD = rate(3_000_000, 15_000_000);
const TEXT = rate(100_000, 400_000);
const VISION = rate(300_000, 2_500_000);
const SPEECH = rate(1_000_000, 2_000_000);
const PRICES: Record<string, HighlightModelRate | null> = {
  lead: LEAD,
  'text-m': TEXT,
  'vision-m': VISION,
  'speech-m': SPEECH,
};
const ref = (model: string) => ({ connector: 'C', model, style: 'OPENAI' });
const CHAINS = {
  text: [ref('text-m')],
  vision: [ref('vision-m')],
  speech: [],
  speechClip: [ref('speech-m')],
};
const PLATFORM: HighlightPlatformRates = { text: TEXT, vision: VISION, speech: SPEECH };

// The production job that motivated the wave: 98.6 minutes, 30 clips, clip lengths 15 s to 180 s.
const JOB = {
  planSlug: 'pro',
  durationMs: 5_914_000,
  clipCount: 30,
  clipMinMs: 15_000,
  clipMaxMs: 180_000,
  models: [{ position: 0, provider: 'P', model: 'lead' }],
  approvedMaxMicroUsd: 100_000_000n,
};
const QUOTE = highlightPlatformQuote(
  {
    clipCount: JOB.clipCount,
    sourceDurationMs: JOB.durationMs,
    clipMinMs: JOB.clipMinMs,
    clipMaxMs: JOB.clipMaxMs,
  },
  LEAD,
  PLATFORM,
  highlightWithRetries,
);

let harness: ReturnType<typeof highlightBillingHarness>;
let service: HighlightPlatformChargeService;
let leadRate: HighlightModelRate | null;

function setUp(job: Record<string, unknown> = {}): void {
  harness = highlightBillingHarness();
  harness.db.addJob({ ...JOB, ...job });
  vi.stubGlobal('fetch', harness.auth.fetch);
  leadRate = LEAD;
  service = new HighlightPlatformChargeService(
    harness.repository,
    harness.fixed,
    {
      rateFor: async (provider: string, model: string) =>
        provider === 'P' ? leadRate : (PRICES[model] ?? null),
    } as never,
    { byVersion: async () => ({ version: 1, config: { platformModelChains: CHAINS } }) } as never,
  );
}

beforeEach(() => setUp());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = (category: Step, requestId: string) => ({
  category,
  jobId: 'job1',
  userId: 'user1',
  requestId,
  signal: new AbortController().signal,
});
const work = (
  cost: bigint | null,
  isUsable = true,
): (() => Promise<HighlightPlatformWork<string>>) =>
  vi.fn(async () => ({ value: 'answer', isUsable, costMicroUsd: cost }));
const charged = (): bigint => harness.db.job()['chargedMicroUsd'] as bigint;
const RESEARCH = QUOTE[Step.CLIP_RESEARCH].perCallMicroUsd;
const RESEARCH_ID = 'hlp:job1:research:3';
const RESEARCH_KEY = highlightPlatformChargeKey(Step.CLIP_RESEARCH, RESEARCH_ID);

describe('a usable call is charged what the provider reported', () => {
  it('holds the call maximum, settles the reported cost, and writes one ledger row', async () => {
    const reported = RESEARCH / 3n;
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(reported));
    expect(outcome).toEqual({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      value: 'answer',
      chargedMicroUsd: reported,
    });
    expect(harness.auth.paidMicroUsd()).toBe(Number(reported));
    expect(harness.auth.requests[0]?.body).toMatchObject({
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      requestId: RESEARCH_KEY,
      workflow: 'highlight_platform',
      fixedCostMicroUsd: Number(RESEARCH),
    });
    expect(harness.db.charges.rows).toMatchObject([
      { idempotencyKey: RESEARCH_KEY, kind: 'MODEL', units: 1, microUsd: reported },
    ]);
    expect(charged()).toBe(reported);
    expect(harness.auth.openHolds()).toHaveLength(0);
    expect(harness.db.owed.rows).toMatchObject([{ outcome: 'COLLECTED', microUsd: reported }]);
  });

  it('never charges more than one call can cost at the quoted rate', async () => {
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(RESEARCH * 10n));
    expect(harness.auth.paidMicroUsd()).toBe(Number(RESEARCH));
    expect(charged()).toBe(RESEARCH);
  });

  it('prices each step at its own chain model, so a step is held to its own maximum', async () => {
    const steps: Array<[Step, string]> = [
      [Step.CAPTION_CORRECTION, 'hlk:clip1:1:0'],
      [Step.CLIP_REHEAR, 'hl:job1:clip:clip1:0'],
    ];
    for (const [step, id] of steps) {
      await service.run(call(step, id), work(10_000_000n));
    }
    const holds = harness.auth.requests.filter((request) => request.path.endsWith('/reserve'));
    expect(holds.map((request) => request.body['fixedCostMicroUsd'])).toEqual([
      Number(QUOTE[Step.CAPTION_CORRECTION].perCallMicroUsd),
      Number(QUOTE[Step.CLIP_REHEAR].perCallMicroUsd),
    ]);
    expect(harness.auth.paidMicroUsd()).toBe(
      Number(
        QUOTE[Step.CAPTION_CORRECTION].perCallMicroUsd + QUOTE[Step.CLIP_REHEAR].perCallMicroUsd,
      ),
    );
  });
});

describe('a request id is charged once, however often it comes back', () => {
  it('a repeat runs the work again, takes no hold and charges nothing', async () => {
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(200n));
    const again = work(900n);
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), again);
    expect(again).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      chargedMicroUsd: 0n,
    });
    expect(harness.auth.holds).toHaveLength(1);
    expect(harness.auth.paidMicroUsd()).toBe(200);
    expect(harness.db.charges.rows).toHaveLength(1);
    expect(charged()).toBe(200n);
  });

  it('a lost finalize is settled by the repeat on the same hold, never a second one', async () => {
    harness.auth.failFinalize = 99;
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(200n));
    expect(harness.auth.openHolds()).toHaveLength(1);
    harness.auth.failFinalize = 0;
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(200n));
    expect(harness.auth.holds).toHaveLength(1);
    expect(harness.auth.paidMicroUsd()).toBe(200);
    expect(charged()).toBe(200n);
  });

  it('two requests of one job are two charges, each under its own key', async () => {
    await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:1'), work(200n));
    await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:2'), work(300n));
    expect(harness.auth.paidMicroUsd()).toBe(500);
    expect(harness.db.charges.rows.map((row) => row['idempotencyKey'])).toEqual([
      'hlx:rs:hlp:job1:research:1',
      'hlx:rs:hlp:job1:research:2',
    ]);
  });
});

describe('a call that would pass the approved maximum is refused before it is sent', () => {
  it('does not run the work, holds nothing and writes nothing', async () => {
    setUp({ approvedMaxMicroUsd: RESEARCH - 1n });
    const never = work(1_000n);
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), never);
    expect(outcome).toMatchObject({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: 'APPROVED_CAP',
    });
    expect(never).not.toHaveBeenCalled();
    expect(harness.auth.requests).toHaveLength(0);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(harness.db.reservations.rows).toHaveLength(0);
  });

  it('counts what the job already charged, and the open reservations of calls in flight', async () => {
    setUp({ approvedMaxMicroUsd: RESEARCH * 2n });
    let release: () => void = () => {};
    const slow = service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:1'), async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { value: 'a', isUsable: true, costMicroUsd: 1n };
    });
    await vi.waitFor(() => expect(harness.db.reservations.rows).toHaveLength(1));
    // One call in flight holds RESEARCH; a second fits, a third would pass the maximum.
    const second = await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:2'), work(1n));
    expect(second.kind).toBe(HighlightChargeOutcomeKind.COMPLETED);
    const never = work(1n);
    const third = await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:3'), never);
    expect(third.kind).toBe(HighlightChargeOutcomeKind.PAUSED);
    expect(never).not.toHaveBeenCalled();
    release();
    await slow;
    expect(charged()).toBe(2n);
  });

  it('an empty wallet refuses too, as a pause for credit', async () => {
    harness.auth.balanceMicroUsd = 0;
    const never = work(1_000n);
    const outcome = await service.run(call(Step.CAPTION_CORRECTION, 'hlk:clip1:1:0'), never);
    expect(outcome).toMatchObject({ kind: HighlightChargeOutcomeKind.PAUSED, reason: 'CREDITS' });
    expect(never).not.toHaveBeenCalled();
    expect(harness.db.charges.rows).toHaveLength(0);
  });
});

describe('a call that gave nothing usable is free, and its key stays free', () => {
  it('a failed or unreadable reply releases the hold and writes no ledger row', async () => {
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(500n, false));
    expect(outcome).toMatchObject({ chargedMicroUsd: 0n });
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(harness.auth.holds[0]?.state).toBe('RELEASED');
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(charged()).toBe(0n);
    expect(harness.db.reservations.rows.every((row) => row['settledAt'] !== null)).toBe(true);
  });

  it('then a usable answer under the same request id is charged, once', async () => {
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(500n, false));
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(300n));
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(400n));
    expect(harness.auth.paidMicroUsd()).toBe(300);
    expect(harness.db.charges.rows).toHaveLength(1);
  });

  it('a call that throws releases the hold and rethrows', async () => {
    await expect(
      service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), async () => {
        throw new Error('provider down');
      }),
    ).rejects.toThrow('provider down');
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(harness.auth.holds[0]?.state).toBe('RELEASED');
    expect(harness.db.charges.rows).toHaveLength(0);
  });

  it('an answer whose cost is unknown, or zero, is the platform cost, never the reserved maximum', async () => {
    await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:1'), work(null));
    await service.run(call(Step.CLIP_RESEARCH, 'hlp:job1:research:2'), work(0n));
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(charged()).toBe(0n);
  });
});

describe('who pays', () => {
  it('a Free job runs the work and moves no money: ClawAI pays, and the estimate quotes it nothing', async () => {
    setUp({ planSlug: 'free' });
    const run = work(5_000n);
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      chargedMicroUsd: 0n,
    });
    expect(harness.auth.requests).toHaveLength(0);
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(harness.db.reservations.rows).toHaveLength(0);
  });

  it('an unmetered account (administrator) is held and settles at zero', async () => {
    harness.auth.unmetered = true;
    const outcome = await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(5_000n));
    expect(outcome).toMatchObject({ chargedMicroUsd: 0n });
    expect(harness.auth.paidMicroUsd()).toBe(0);
    expect(charged()).toBe(0n);
  });

  it('a price the meter cannot read is a meter that cannot answer: nothing is sent', async () => {
    leadRate = null;
    const never = work(1n);
    await expect(service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), never)).rejects.toBeInstanceOf(
      HighlightMeterUnavailableError,
    );
    expect(never).not.toHaveBeenCalled();
    expect(harness.auth.requests).toHaveLength(0);
  });

  it("a job of another user's id is never charged to this one", async () => {
    await expect(
      service.run({ ...call(Step.CLIP_RESEARCH, RESEARCH_ID), userId: 'user2' }, work(1n)),
    ).rejects.toThrow();
    expect(harness.auth.requests).toHaveLength(0);
  });
});

describe('the sweep: only the share the doubled sweep added is the user’s', () => {
  const SWEEP = QUOTE[Step.SWEEP].perCallMicroUsd;
  const REQUEST = 'hlp:job1:unit0#4';

  it('is half of 740 sheets now and 370 before, so half of the reported cost', () => {
    expect(highlightSweepShare(5_914_000)).toEqual({ numerator: 370n, denominator: 740n });
    expect(highlightSweepShare(0)).toEqual({ numerator: 0n, denominator: 1n });
    expect(highlightSweepShare(7_000)).toEqual({ numerator: 0n, denominator: 1n });
  });

  it('charges the share of the reported cost, and holds the share of the maximum', async () => {
    await service.run(call(Step.SWEEP, REQUEST), work(SWEEP / 5n));
    expect(harness.auth.requests[0]?.body['fixedCostMicroUsd']).toBe(Number((SWEEP + 1n) / 2n));
    expect(harness.auth.paidMicroUsd()).toBe(Number(SWEEP / 5n / 2n));
  });

  it('never charges above the share of one call’s maximum', async () => {
    await service.run(call(Step.SWEEP, REQUEST), work(SWEEP * 4n));
    expect(harness.auth.paidMicroUsd()).toBe(Number(SWEEP / 2n));
  });

  it('is not stopped by the cap or an empty wallet: the analysis is mandatory, the platform pays the share', async () => {
    harness.auth.balanceMicroUsd = 0;
    const run = work(SWEEP / 5n);
    const outcome = await service.run(call(Step.SWEEP, REQUEST), run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      chargedMicroUsd: 0n,
    });
    expect(harness.db.charges.rows).toHaveLength(0);
    expect(harness.auth.paidMicroUsd()).toBe(0);
  });

  it('a source with no added sheet charges no share at all', async () => {
    setUp({ durationMs: 7_000 });
    const run = work(SWEEP);
    await service.run(call(Step.SWEEP, REQUEST), run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(harness.auth.requests).toHaveLength(0);
  });
});

describe('a step can never be charged more than its estimate line', () => {
  it('stops a step at the quote’s high calls, whatever each call cost: the rest are the platform’s', async () => {
    const step = QUOTE[Step.CLIP_RESEARCH];
    // The job's own 30 clips make 30 requests; a repeat storm of new ids passes the 38 quoted calls.
    for (let index = 0; index < step.highCalls + 5; index += 1) {
      await service.run(
        call(Step.CLIP_RESEARCH, `hlp:job1:research:${String(index)}`),
        work(step.perCallMicroUsd),
      );
    }
    const total = harness.db.charges.rows.reduce(
      (sum, row) => sum + (row['microUsd'] as bigint),
      0n,
    );
    expect(harness.db.charges.rows).toHaveLength(step.highCalls);
    expect(total).toBe(step.perCallMicroUsd * BigInt(step.highCalls));
    expect(harness.auth.paidMicroUsd()).toBe(Number(total));
  });

  it('the 30-clip, 98.6-minute job: every step at its allowance, every call at its maximum, is at most the estimate’s platform high', async () => {
    const platformHigh = sumHighlightPlatformLines(
      highlightPlatformLines(
        {
          userId: 'user1',
          planSlug: 'pro',
          policy: { platformModelChains: CHAINS } as never,
          sourceDurationMs: JOB.durationMs,
          clipCount: JOB.clipCount,
          aspect: HighlightAspect.PORTRAIT,
          picks: [],
          clipMinMs: JOB.clipMinMs,
          clipMaxMs: JOB.clipMaxMs,
        } satisfies HighlightEstimateInput,
        LEAD,
        PLATFORM,
        highlightWithRetries,
      ),
    ).highMicroUsd;
    const steps: Array<[Step, string]> = [
      [Step.CLIP_RESEARCH, 'hlp:job1:research:'],
      [Step.CAPTION_CORRECTION, 'hlk:clip1:1:'],
      [Step.CLIP_REHEAR, 'hl:job1:clip:clip1:'],
      [Step.SWEEP, 'hlp:job1:unit0#'],
    ];
    for (const [step, prefix] of steps) {
      const line = QUOTE[step];
      // Twice as many requests as the quote counts, each reporting ten times its maximum.
      for (let index = 0; index < line.highCalls * 2; index += 1) {
        await service.run(
          call(step, `${prefix}${String(index)}`),
          work(line.perCallMicroUsd * 10n),
        );
      }
    }
    const total = harness.db.charges.rows.reduce(
      (sum, row) => sum + (row['microUsd'] as bigint),
      0n,
    );
    expect(total).toBeGreaterThan(0n);
    expect(total).toBeLessThanOrEqual(platformHigh);
    expect(charged()).toBe(total);
    expect(BigInt(harness.auth.paidMicroUsd())).toBe(total);
  }, 60_000);

  it('holds for every clip count, source length and clip range a plan allows (the same plan functions)', () => {
    const lengths = [0, 7_000, 16_000, 600_000, 5_914_000, 7_200_000];
    const ranges: Array<[number, number]> = [
      [15_000, 15_000],
      [15_000, 180_000],
      [60_000, 60_000],
      [180_000, 180_000],
    ];
    for (const clipCount of [1, 2, 7, 20, 30, 50]) {
      for (const sourceDurationMs of lengths) {
        for (const [clipMinMs, clipMaxMs] of ranges) {
          const input = { clipCount, sourceDurationMs, clipMinMs, clipMaxMs };
          const quote = highlightPlatformQuote(input, LEAD, PLATFORM, highlightWithRetries);
          const lines = highlightPlatformLines(
            { ...(input as HighlightEstimateInput) },
            LEAD,
            PLATFORM,
            highlightWithRetries,
          );
          const quoted = sumHighlightPlatformLines(lines).highMicroUsd;
          let reachable = 0n;
          for (const step of Object.values(Step)) {
            const share = step === Step.SWEEP ? highlightSweepShare(sourceDurationMs) : undefined;
            reachable += highlightPlatformChargeLine(quote[step], share).capMicroUsd;
          }
          expect(reachable).toBeLessThanOrEqual(quoted);
        }
      }
    }
  });

  it('a single call is never due more than its reserve, whatever it reports', () => {
    const line = highlightPlatformChargeLine(QUOTE[Step.SWEEP], highlightSweepShare(5_914_000));
    for (const cost of [0n, 1n, 17n, line.perCallMicroUsd, line.perCallMicroUsd * 99n]) {
      expect(highlightPlatformDueMicroUsd(line, cost, true)).toBeLessThanOrEqual(
        line.reserveMicroUsd,
      );
    }
    expect(highlightPlatformDueMicroUsd(line, 5n, false)).toBe(0n);
    expect(highlightPlatformDueMicroUsd(line, null, true)).toBe(0n);
    expect(highlightPlatformDueMicroUsd(line, -5n, true)).toBe(0n);
  });
});

describe('a job refunded for delivering no clip gets these charges back too', () => {
  it('the platform charge is a spend reservation of the job, so its hold id is in the refund groups', async () => {
    await service.run(call(Step.CLIP_RESEARCH, RESEARCH_ID), work(400n));
    await service.run(call(Step.CLIP_REHEAR, 'hl:job1:clip:clip1:0'), work(500n));
    // What the database trigger writes into `highlight_job_refunds.holds`: every reservation of the job.
    const holds = harness.db.reservations.rows.map((row) => ({
      jobId: row['jobId'] as string,
      kind: row['kind'] as never,
      reservationKey: row['reservationKey'] as string,
    }));
    const [group] = highlightDebitGroups(holds);
    expect(group?.requestIds).toEqual([
      RESEARCH_KEY,
      highlightPlatformChargeKey(Step.CLIP_REHEAR, 'hl:job1:clip:clip1:0'),
    ]);
    // auth holds each under its charge key, so the refund of that id returns the money.
    expect(harness.auth.holds.map((hold) => hold.requestId)).toEqual(group?.requestIds);
    expect(highlightPlatformChargeKeyPrefix(Step.CLIP_RESEARCH)).toBe('hlx:rs:');
  });
});
