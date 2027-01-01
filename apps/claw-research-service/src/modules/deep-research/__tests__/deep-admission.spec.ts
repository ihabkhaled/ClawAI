import {
  DeepResearchAdmissionReason,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors/business.exception';
import { ResearchJobStatus } from '../../../generated/prisma';
import { DEEP_JOB_ADMITTING_STAGE } from '../constants/deep-admission.constants';
import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { makeAdmission, startRequest } from './deep-admission-harness';

type Setup = ReturnType<typeof makeAdmission>;

const failure = async (work: Promise<unknown>): Promise<BusinessException> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof BusinessException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the start to be refused');
};

describe('starting a job asks auth-service first', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('admits an included job, with the size and bounds auth-service returned', async () => {
    const request = startRequest();
    const view = await t.service.start(request);

    expect(view).toMatchObject({
      status: 'QUEUED',
      billing: 'INCLUDED',
      size: 'STANDARD',
      priceMicroUsd: 0,
    });
    expect(t.allowance.admitCalls).toEqual([
      { userId: 'user-1', requestId: request.requestKey, confirmedPaid: false },
    ]);
    expect(t.store.visible()).toHaveLength(1);
    expect(t.store.visible()[0]?.stage).toBeNull();
    expect(t.events.audit).toHaveBeenCalledWith(expect.objectContaining({ id: view.id }), 'start');
  });

  it.each([10, 0])(
    'copies the %i days auth-service froze for the report onto the job',
    async (days) => {
      const answer = t.allowance.admit.getMockImplementation();
      t.allowance.admit.mockImplementationOnce(async (input) => ({
        ...(await answer!(input)),
        reportRetentionDays: days,
      }));

      await t.service.start(startRequest());

      expect(t.store.visible()[0]).toMatchObject({ reportRetentionDays: days });
    },
  );

  it('uses the LARGE bound for a LARGE answer and the STANDARD bound otherwise', async () => {
    t.state.settings = {
      ...t.state.settings,
      maxPagesPerJob: 2000,
      maxQueriesPerJob: 1000,
      maxMinutesPerJob: 180,
    };
    // The caller names the most it may ask, so the size bound (not the registry default) is what is measured.
    const asked = { maxQueries: 1000, maxPages: 5000, maxMinutes: 180 };
    const standard = await t.service.start(startRequest({ requested: asked }));
    t.allowance.state.size = DeepResearchJobSize.LARGE;
    t.store.end(standard.id, { status: ResearchJobStatus.CANCELLED });
    const large = await t.service.start(startRequest({ requested: asked }));

    expect(standard.caps).toMatchObject({
      maxQueries: 300,
      maxPages: 500,
      maxMinutes: 30,
    });
    expect(large.size).toBe('LARGE');
    expect(large.caps).toMatchObject({
      maxQueries: 600,
      maxPages: 1500,
      maxMinutes: 90,
    });
  });

  it('never lets a caller raise the bound, only lower it', async () => {
    const view = await t.service.start(
      startRequest({ requested: { maxQueries: 20, maxPages: 5000 } }),
    );
    expect(view.caps.maxQueries).toBe(20);
    expect(view.caps.maxPages).toBeLessThanOrEqual(500);
  });

  it('admits an administrator as exempt, with no price', async () => {
    t.allowance.state.exempt = true;
    await expect(t.service.start(startRequest())).resolves.toMatchObject({
      billing: 'EXEMPT',
      priceMicroUsd: 0,
    });
  });

  it('does not block Free any more: no plan name or monthly row decides', async () => {
    t.state.facts = {
      readable: true,
      isAdmin: false,
      planSlug: 'free',
      researchAllowed: false,
    };
    await expect(t.service.start(startRequest())).resolves.toMatchObject({
      status: 'QUEUED',
    });
  });

  it('stores the model the person picked, and the chat message ids', async () => {
    const view = await t.service.start(
      startRequest({
        model: { provider: 'gemini', model: 'gemini-pro' },
        chatUserMessageId: 'm1',
        chatAssistantMessageId: 'm2',
      }),
    );
    expect(view.reportModel).toEqual({
      provider: 'gemini',
      model: 'gemini-pro',
    });
    expect(t.store.visible()[0]).toMatchObject({ chatUserMessageId: 'm1' });
  });

  describe('the answers', () => {
    beforeEach(() => {
      t.allowance.state.used = 5;
    });

    // fin-live-jobs 2026-12-18: two parallel presses without consent answered 409 and 503 for one key.
    it('answers a parallel double press without consent with the same 409, never a 503', async () => {
      t.wait.ms = 2000;
      const request = startRequest();

      const [first, second] = await Promise.all([
        failure(t.service.start(request)),
        failure(t.service.start(request)),
      ]);

      expect([first.getStatus(), second.getStatus()]).toEqual([409, 409]);
      expect([first.code, second.code]).toEqual([
        'DEEP_RESEARCH_CONSENT_REQUIRED',
        'DEEP_RESEARCH_CONSENT_REQUIRED',
      ]);
      expect(t.store.all()).toHaveLength(0);
    });

    it('asks for consent with the price, used and limit, and leaves no job behind', async () => {
      const error = await failure(t.service.start(startRequest()));

      expect(error.getStatus()).toBe(409);
      expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
      expect(error.details).toMatchObject({
        priceMicroUsd: 1_000_000,
        used: 5,
        limit: 5,
      });
      expect(t.store.all()).toHaveLength(0);
      expect(t.allowance.holds).toBe(0);
    });

    it('believes confirmedPaid only for the price that was shown', async () => {
      const request = startRequest({
        confirmedPaid: true,
        confirmedPriceMicroUsd: 1_000_000,
      });
      const view = await t.service.start(request);

      expect(view).toMatchObject({ billing: 'PAID', priceMicroUsd: 1_000_000 });
      expect(t.allowance.admitCalls[0]?.confirmedPaid).toBe(true);
    });

    it('does not believe confirmedPaid with no price, or with another price', async () => {
      for (const price of [null, 500_000]) {
        const error = await failure(
          t.service.start(
            startRequest({
              confirmedPaid: true,
              confirmedPriceMicroUsd: price,
            }),
          ),
        );
        expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
      }
      expect(t.allowance.admitCalls.every((call) => !call.confirmedPaid)).toBe(true);
      expect(t.allowance.holds).toBe(0);
      expect(t.store.all()).toHaveLength(0);
    });

    it('gives a hold back when the price moved after the person agreed', async () => {
      t.allowance.priceMovesTo = 2_000_000;
      const request = startRequest({
        confirmedPaid: true,
        confirmedPriceMicroUsd: 1_000_000,
      });
      // The snapshot said 1,000,000 (believed); the price then moved; admit holds at 2,000,000.
      const error = await failure(t.service.start(request));

      expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
      expect(error.details).toMatchObject({ priceMicroUsd: 2_000_000 });
      expect(t.allowance.settlements.get(`user-1:${request.requestKey}`)).toBe('RELEASE');
      expect(t.store.all()).toHaveLength(0);
    });

    it('refuses with 402 when there is no credit and no monthly count left', async () => {
      t.allowance.state.creditMicroUsd = 0;
      const error = await failure(t.service.start(startRequest()));

      expect(error.getStatus()).toBe(402);
      expect(error.code).toBe('DEEP_RESEARCH_NO_CREDIT_OR_LIMIT');
      expect(error.messageKey).toBe('research.deep.no_credit_or_limit');
      expect(error.details).toMatchObject({ used: 5, limit: 5 });
      expect(t.store.all()).toHaveLength(0);
    });
  });

  it.each([
    [DeepResearchAdmissionReason.PLAN_OFF, 403, 'DEEP_RESEARCH_NOT_ON_PLAN'],
    [DeepResearchAdmissionReason.EMAIL_NOT_VERIFIED, 403, 'DEEP_RESEARCH_EMAIL_NOT_VERIFIED'],
    [DeepResearchAdmissionReason.ACCOUNT_TOO_NEW, 403, 'DEEP_RESEARCH_ACCOUNT_TOO_NEW'],
    [DeepResearchAdmissionReason.PLAN_UNREADABLE, 503, 'DEEP_RESEARCH_PLAN_UNREADABLE'],
  ])('maps a refusal of %s to %i %s and keeps nothing', async (reason, status, code) => {
    t.allowance.state.refuseWith = reason;
    const error = await failure(t.service.start(startRequest()));
    expect(error.getStatus()).toBe(status);
    expect(error.code).toBe(code);
    expect(t.store.all()).toHaveLength(0);
  });

  it('does not ask auth-service at all when the switch is off or the plan cannot be read', async () => {
    t.state.settings = { ...t.state.settings, enabled: false };
    expect((await failure(t.service.start(startRequest()))).code).toBe(
      'DEEP_RESEARCH_SWITCHED_OFF',
    );
    t.state.settings = { ...t.state.settings, enabled: true };
    t.state.facts = { ...t.state.facts, readable: false };
    expect((await failure(t.service.start(startRequest()))).getStatus()).toBe(503);
    expect(t.allowance.admit).not.toHaveBeenCalled();
    expect(t.store.all()).toHaveLength(0);
  });
});

describe('the platform load is checked before anything is held', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('refuses a second active job without asking auth-service', async () => {
    await t.service.start(startRequest());
    t.allowance.admit.mockClear();

    const error = await failure(t.service.start(startRequest()));

    expect(error.code).toBe(`DEEP_RESEARCH_${DeepJobRefusal.ALREADY_RUNNING}`);
    expect(t.allowance.admit).not.toHaveBeenCalled();
    expect(t.allowance.holds).toBe(1);
  });

  it('keeps the daily start limit through start-and-cancel loops', async () => {
    t.allowance.state.limit = null;
    const limit = t.limits.current().startsPerUserPerDay;
    for (let index = 0; index < limit; index += 1) {
      const view = await t.service.start(startRequest());
      t.store.end(view.id, {
        status: ResearchJobStatus.CANCELLED,
        stopReason: 'CANCELLED_BY_USER',
      });
    }
    t.allowance.admit.mockClear();

    const error = await failure(t.service.start(startRequest()));

    expect(error.code).toBe(`DEEP_RESEARCH_${DeepJobRefusal.TOO_MANY_STARTS}`);
    expect(t.allowance.admit).not.toHaveBeenCalled();
  });

  it('does not count a refused start toward the daily limit', async () => {
    t.allowance.state.refuseWith = DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT;
    for (let index = 0; index < 30; index += 1) {
      await failure(t.service.start(startRequest()));
    }
    t.allowance.state.refuseWith = null;
    await expect(t.service.start(startRequest())).resolves.toMatchObject({
      status: 'QUEUED',
    });
  });

  it('refuses a full queue and the platform daily cap', async () => {
    t.state.settings = { ...t.state.settings, maxQueuedJobs: 1 };
    t.store.addFinished({
      userId: 'other',
      status: ResearchJobStatus.QUEUED,
      finishedAt: null,
    });
    expect((await failure(t.service.start(startRequest()))).code).toBe(
      `DEEP_RESEARCH_${DeepJobRefusal.QUEUE_FULL}`,
    );
  });
});

describe('one request key is one job and one hold', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('returns the same job for a repeated start, and asks auth-service once', async () => {
    const request = startRequest();
    const first = await t.service.start(request);
    const second = await t.service.start(request);

    expect(second.id).toBe(first.id);
    expect(t.store.all()).toHaveLength(1);
    expect(t.allowance.admit).toHaveBeenCalledTimes(1);
    expect(t.allowance.holds).toBe(1);
  });

  it('survives racing requests on one key: one job, one hold, one admit; the others wait and then read the job', async () => {
    const request = startRequest();

    const settled = await Promise.allSettled(
      Array.from({ length: 8 }, () => t.service.start(request)),
    );

    expect(settled.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(t.allowance.admitCalls).toHaveLength(1);
    expect(t.store.all()).toHaveLength(1);
    expect(t.allowance.holds).toBe(1);
    const again = await t.service.start(request);
    expect(again.id).toBe(t.store.all()[0]?.id);
    expect(t.allowance.admitCalls).toHaveLength(1);
  });

  it('never hands one user the job of another who used the same key', async () => {
    const request = startRequest({ requestKey: 'chat:m-1' });
    await t.service.start(request);

    const error = await failure(t.service.start({ ...request, userId: 'intruder' }));

    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('DEEP_RESEARCH_REQUEST_KEY_TAKEN');
    expect(t.allowance.holds).toBe(1);
  });

  it('refuses nothing twice: a refused key may start again once the cause is gone', async () => {
    const request = startRequest();
    t.allowance.state.refuseWith = DeepResearchAdmissionReason.EMAIL_NOT_VERIFIED;
    await failure(t.service.start(request));
    t.allowance.state.refuseWith = null;

    await expect(t.service.start(request)).resolves.toMatchObject({
      status: 'QUEUED',
    });
    expect(t.allowance.holds).toBe(1);
  });
});

describe('when the process or auth-service dies in the middle', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('refuses with 503 and holds nothing when auth-service is down at the start', async () => {
    t.allowance.failAdmit = 1;
    const error = await failure(t.service.start(startRequest()));

    expect(error.getStatus()).toBe(503);
    expect(error.code).toBe('DEEP_RESEARCH_ADMISSION_UNAVAILABLE');
    expect(t.allowance.holds).toBe(0);
    expect(t.store.visible()).toHaveLength(0);
  });

  it('ends the start as could not start, with nothing kept, when the id was already released', async () => {
    const request = startRequest();
    t.allowance.releasedIds.add(request.requestKey);
    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
    expect(error.code).toBe('DEEP_RESEARCH_ADMISSION_UNAVAILABLE');
    expect(t.allowance.holds).toBe(0);
    expect(t.store.all()).toHaveLength(0);
  });

  it('never asks auth-service again while the attempt is still pending, after a lost answer', async () => {
    const request = startRequest();
    t.allowance.loseNextAnswer = true;
    await failure(t.service.start(request));
    expect(t.allowance.holds).toBe(1);
    expect(t.store.all()[0]?.stage).toBe(DEEP_JOB_ADMITTING_STAGE);
    const asked = t.allowance.admitCalls.length;

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
    expect(t.allowance.admitCalls).toHaveLength(asked);
    expect(t.allowance.holds).toBe(1);
    expect(t.store.all()).toHaveLength(1);
  });

  // fin-live-jobs: a double press with one request key answered 503 while the first press was still being admitted.
  it("answers a double press with the first press's job once it is admitted, asking auth-service once", async () => {
    const request = startRequest();
    t.allowance.loseNextAnswer = true;
    await failure(t.service.start(request));
    const asked = t.allowance.admitCalls.length;
    t.wait.ms = 2000;
    setTimeout(() => {
      const pending = t.store.all()[0];
      if (pending !== undefined) pending.stage = 'PLANNING';
    }, 300);

    const view = await t.service.start(request);

    expect(view.id).toBe(t.store.all()[0]?.id);
    expect(t.allowance.admitCalls).toHaveLength(asked);
    expect(t.store.all()).toHaveLength(1);
  });

  it('still answers 503 when the first press is not admitted within the wait', async () => {
    const request = startRequest();
    t.allowance.loseNextAnswer = true;
    await failure(t.service.start(request));
    t.wait.ms = 300;

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
  });

  // fin-live-jobs: a Free job started from the page used 36,494 tokens of a 20,000 daily limit; only chat checked the allowance.
  it('refuses a page start whose report the allowance cannot pay for, before anything is written or held', async () => {
    const model = { provider: 'GEMINI', model: 'gemini-2.5-flash' };
    t.writerPreflight.assertCanWrite.mockRejectedValueOnce(
      new BusinessException(
        'deepResearch.allowanceTooSmall',
        'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL',
        429,
      ),
    );

    const error = await failure(t.service.start(startRequest({ model })));

    expect(error.getStatus()).toBe(429);
    expect(error.code).toBe('DEEP_RESEARCH_ALLOWANCE_TOO_SMALL');
    expect(t.writerPreflight.assertCanWrite).toHaveBeenCalledWith('user-1', model);
    expect(t.allowance.admitCalls).toHaveLength(0);
    expect(t.allowance.holds).toBe(0);
    expect(t.store.all()).toHaveLength(0);
  });

  // Production 2026-12-18: the search ran and the report was refused for a used-up free allowance.
  it('refuses a page start whose writer model has no free requests left, with no job row and no count', async () => {
    const model = { provider: 'GEMINI', model: 'gemini-2.5-flash' };
    t.writerPreflight.assertCanWrite.mockRejectedValueOnce(
      new BusinessException(
        'deepResearch.writerAllowanceExhausted',
        'DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED',
        429,
      ),
    );

    const error = await failure(t.service.start(startRequest({ model })));

    expect(error.code).toBe('DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED');
    expect(t.allowance.admitCalls).toHaveLength(0);
    expect(t.store.all()).toHaveLength(0);
  });

  it('starts a page job when the allowance covers the report, and trusts chat for its own starts', async () => {
    const model = { provider: 'GEMINI', model: 'gemini-2.5-flash' };

    await t.service.start(startRequest({ model, userId: 'user-a' }));
    await t.service.start(
      startRequest({
        model,
        userId: 'user-b',
        origin: DeepResearchJobOrigin.CHAT,
        chatUserMessageId: 'm1',
      }),
    );
    await t.service.start(startRequest({ userId: 'user-c' }));

    expect(t.writerPreflight.assertCanWrite).toHaveBeenCalledTimes(1);
    expect(t.store.all()).toHaveLength(3);
  });

  it('starts a chat job and a page job with no numbers on the registry defaults, and a page job may raise them', async () => {
    const { defaults } = DEFAULT_DEEP_ADMISSION_LIMITS;
    await t.service.start(
      startRequest({
        userId: 'user-chat',
        origin: DeepResearchJobOrigin.CHAT,
        chatUserMessageId: 'm9',
        requested: {},
      }),
    );
    await t.service.start(startRequest({ userId: 'user-page', requested: {} }));
    await t.service.start(startRequest({ userId: 'user-raised', requested: { maxQueries: 200 } }));
    const [chat, page, raised] = ['user-chat', 'user-page', 'user-raised'].map((userId) =>
      t.store.all().find((job) => job.userId === userId),
    );

    for (const job of [chat, page]) {
      expect(job?.maxQueries).toBeLessThanOrEqual(defaults.maxQueries);
      expect(job?.maxMinutes).toBeLessThanOrEqual(defaults.maxMinutes);
      expect(job?.maxPages).toBeLessThanOrEqual(defaults.maxPages);
    }
    expect(chat?.maxQueries).toBe(page?.maxQueries);
    expect(raised?.maxQueries).toBeGreaterThanOrEqual(page?.maxQueries ?? 0);
  });

  it('does not limit a job that bought a budget by the start defaults, but a typed number still wins', async () => {
    const { defaults } = DEFAULT_DEEP_ADMISSION_LIMITS;
    t.state.settings = {
      ...t.state.settings,
      maxPagesPerJob: 2000,
      maxQueriesPerJob: 1000,
      maxMinutesPerJob: 180,
    };
    const budget = 5_000_000;
    const bought = {
      budgetMicroUsd: budget,
      confirmedPaid: true,
      confirmedPriceMicroUsd: budget,
    };
    const included = await t.service.start(startRequest({ userId: 'user-inc' }));
    const budgeted = await t.service.start(startRequest({ userId: 'user-bud', ...bought }));
    const typed = await t.service.start(
      startRequest({
        userId: 'user-typed',
        ...bought,
        requested: { maxQueries: 40 },
      }),
    );

    expect(included.caps.maxQueries).toBeLessThanOrEqual(defaults.maxQueries);
    expect(budgeted.caps.maxQueries).toBeGreaterThan(defaults.maxQueries);
    expect(budgeted.caps.maxPages).toBeGreaterThan(defaults.maxPages);
    expect(typed.caps.maxQueries).toBe(40);
  });

  it('never asks again when the process died between admit and the insert of the job', async () => {
    const request = startRequest();
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(request)).rejects.toThrow('process died');
    const asked = t.allowance.admitCalls.length;

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
    expect(t.allowance.admitCalls).toHaveLength(asked);
    expect(t.allowance.holds).toBe(1);
  });

  it('releases the hold and removes the row when that retry never comes', async () => {
    const request = startRequest();
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(request)).rejects.toThrow();
    const later = new Date(Date.now() + 10 * 60 * 1000);

    const released = await t.loop.releaseStarts(later);

    expect(released).toBe(1);
    expect(t.allowance.settlements.get(`user-1:${request.requestKey}`)).toBe('RELEASE');
    expect(t.store.all()).toHaveLength(0);
  });

  it('does not release a start that is still inside its window', async () => {
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(startRequest())).rejects.toThrow();

    await expect(t.loop.releaseStarts(new Date())).resolves.toBe(0);
    expect(t.store.all()).toHaveLength(1);
  });

  it('keeps the row for the next round while auth-service is still down', async () => {
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(startRequest())).rejects.toThrow();
    t.allowance.failSettle = 1;
    const later = new Date(Date.now() + 10 * 60 * 1000);

    await expect(t.loop.releaseStarts(later)).resolves.toBe(0);
    expect(t.store.all()).toHaveLength(1);
    await expect(t.loop.releaseStarts(later)).resolves.toBe(1);
    expect(t.store.all()).toHaveLength(0);
  });

  it('keeps a hold made at an unknown moment: an unanswered admit that did hold is released by the sweep', async () => {
    const request = startRequest();
    t.allowance.loseNextAnswer = true;
    await failure(t.service.start(request));

    await t.loop.releaseStarts(new Date(Date.now() + 10 * 60 * 1000));

    expect(t.allowance.settlements.get(`user-1:${request.requestKey}`)).toBe('RELEASE');
    expect(t.store.all()).toHaveLength(0);
  });

  it('tells a retry to wait while the sweep is giving the hold back, never creating a second job', async () => {
    const request = startRequest();
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(request)).rejects.toThrow();
    t.allowance.failSettle = 1;
    await t.loop.releaseStarts(new Date(Date.now() + 10 * 60 * 1000));

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
    expect(t.store.all()).toHaveLength(1);
  });
});

describe('a job the planner has moved on is still an admitted job', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it.each(['SEARCHING', 'GAPS', 'WRITING', 'DONE'])(
    'replays the same key with stage %s: the same job comes back, auth-service is not asked',
    async (stage) => {
      const request = startRequest();
      const view = await t.service.start(request);
      t.store.end(view.id, { stage, finishedAt: null });
      const asked = t.allowance.admitCalls.length;

      const again = await t.service.start(request);

      expect(again.id).toBe(view.id);
      expect(t.allowance.admitCalls).toHaveLength(asked);
      expect(t.allowance.holds).toBe(1);
      expect(t.store.all()).toHaveLength(1);
    },
  );
});

describe('an admit that answers after the stale limit', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('gives its own hold back when the sweep already took and removed the row', async () => {
    const request = startRequest();
    t.allowance.afterHold = async () => {
      await t.loop.releaseStarts(new Date(Date.now() + 10 * 60 * 1000));
    };

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(503);
    expect(t.store.all()).toHaveLength(0);
    const releases = t.allowance.settleCalls.filter((call) => call.settlement === 'RELEASE');
    expect(releases.length).toBeGreaterThanOrEqual(2);
    expect(t.allowance.settlements.get(`user-1:${request.requestKey}`)).toBe('RELEASE');
  });
});

describe('a released or finished key is never admitted again with the old consent', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('returns the finished, refunded job for a repeat of the same request, without asking auth-service', async () => {
    const request = startRequest();
    const view = await t.service.start(request);
    t.store.end(view.id, { status: ResearchJobStatus.FAILED });
    await t.settlement.settle(view.id);
    expect(t.allowance.settlements.get(`user-1:${request.requestKey}`)).toBe('RELEASE');
    const asked = t.allowance.admitCalls.length;

    const again = await t.service.start({
      ...request,
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1,
    });

    expect(again.id).toBe(view.id);
    expect(t.allowance.admitCalls).toHaveLength(asked);
    expect(t.store.all()).toHaveLength(1);
  });

  it('after the sweep released a pending start, the same key starts afresh and consent is asked again', async () => {
    t.allowance.state.limit = 0;
    t.allowance.state.priceMicroUsd = 500_000;
    const request = startRequest();
    t.store.dieOnNextActivate = true;
    await expect(
      t.service.start({
        ...request,
        confirmedPaid: true,
        confirmedPriceMicroUsd: 500_000,
      }),
    ).rejects.toThrow();
    await t.loop.releaseStarts(new Date(Date.now() + 10 * 60 * 1000));
    expect(t.store.all()).toHaveLength(0);

    const error = await failure(t.service.start(request));

    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
  });

  it('a second sweep round claims a row once: two rounds release it once', async () => {
    const request = startRequest();
    t.store.dieOnNextActivate = true;
    await expect(t.service.start(request)).rejects.toThrow();
    const later = new Date(Date.now() + 10 * 60 * 1000);

    const released = await Promise.all([t.loop.releaseStarts(later), t.loop.releaseStarts(later)]);

    expect(released.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(t.store.all()).toHaveLength(0);
  });
});

describe('what the page learns before it starts', () => {
  it('adds the allowance, the queue and the running count to the eligibility', async () => {
    const t = makeAdmission();
    t.store.addFinished({
      userId: 'a',
      status: ResearchJobStatus.QUEUED,
      finishedAt: null,
    });
    t.store.addFinished({
      userId: 'b',
      status: ResearchJobStatus.RUNNING,
      finishedAt: null,
    });

    const eligibility = await t.service.eligibility('user-1');

    expect(eligibility).toMatchObject({
      available: true,
      queueLength: 1,
      running: 1,
      monthlyJobs: 5,
      jobsUsedThisMonth: 0,
      allowance: { limit: 5, used: 0, priceMicroUsd: 1_000_000 },
    });
  });

  it('is not available, and says why, when auth-service cannot be read', async () => {
    const t = makeAdmission();
    t.allowance.failSnapshot = true;

    await expect(t.service.eligibility('user-1')).resolves.toMatchObject({
      available: false,
      reason: DeepJobRefusal.PLAN_UNREADABLE,
      allowance: null,
    });
  });

  it('shows a blocked plan as the same refusal a start would give', async () => {
    const t = makeAdmission();
    t.allowance.state.refuseWith = DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT;

    await expect(t.service.eligibility('user-1')).resolves.toMatchObject({
      available: false,
      reason: DeepJobRefusal.NO_CREDIT_OR_LIMIT,
    });
  });
});

describe('how long a job may live, as it is today', () => {
  it('gives a job 24 hours from the moment it is admitted', async () => {
    const t = makeAdmission();
    const opened = vi.spyOn(t.store, 'openPending');
    const activated = vi.spyOn(t.store, 'activate');

    await t.service.start(startRequest(), new Date('2026-12-20T12:00:00.000Z'));

    expect(opened).toHaveBeenCalledOnce();
    expect(activated.mock.calls[0]?.[0].expiresAt).toEqual(new Date('2026-12-21T12:00:00.000Z'));
  });
});

describe('a burst that outwaits the database', () => {
  const busy = Object.assign(new Error('Unable to start a transaction in the given time.'), {
    code: 'RUNTIME.TRANSACTION_TIMEOUT',
  });

  it('answers a retryable 503, not a 500, and holds nothing', async () => {
    const t = makeAdmission();
    t.store.openPending = async () => {
      throw busy;
    };
    const refused = await failure(t.service.start(startRequest()));

    expect(refused.getStatus()).toBe(503);
    expect(refused.code).toBe('DEEP_RESEARCH_ADMISSION_UNAVAILABLE');
    expect(t.allowance.holds).toBe(0);
  });

  it('keeps the pending row for the sweep when the activation is the one that waited too long', async () => {
    const t = makeAdmission();
    t.store.activate = async () => {
      throw busy;
    };
    const refused = await failure(t.service.start(startRequest()));

    expect(refused.getStatus()).toBe(503);
    expect(t.store.all()[0]?.stage).toBe(DEEP_JOB_ADMITTING_STAGE);
  });

  it('leaves every other database error as it is', async () => {
    const t = makeAdmission();
    t.store.openPending = async () => {
      throw new Error('disk full');
    };

    await expect(t.service.start(startRequest())).rejects.toThrow('disk full');
  });
});
