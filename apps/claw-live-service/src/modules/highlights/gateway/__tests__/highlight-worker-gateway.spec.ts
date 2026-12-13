import 'reflect-metadata';
import { request as httpRequestNode } from 'node:http';

import {
  HighlightActivityKind,
  HighlightErrorCode,
  HighlightEventType,
  HighlightPauseReason,
  HighlightStage,
  PaygSurface,
} from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HighlightChargeKind } from '../../../../generated/prisma';
import { HIGHLIGHT_OBSERVE_SYSTEM_PROMPT } from '../../analysis/constants/highlight-observe-prompt.constants';
import { highlightObserveReplySchema } from '../../analysis/schemas/highlight-observe-reply.schema';
import { HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT } from '../../copy/constants/highlight-clip-research-prompt.constants';
import { highlightClipResearchReplySchema } from '../../copy/schemas/highlight-clip-research.schema';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB } from '../../contracts/constants/highlight-policy.constants';
import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import { HIGHLIGHT_BRIEF_SYSTEM_PROMPT } from '../../research/constants/highlight-research-prompt.constants';
import { HIGHLIGHT_JUDGE_SYSTEM_PROMPT } from '../../selection/constants/highlight-judge-prompt.constants';
import { highlightJudgeReplySchema } from '../../selection/utilities/highlight-judge-reply.utility';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_URL_PREFIX,
} from '../constants/highlight-gateway.constants';
import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';
import {
  INTER_SERVICE_TOKEN,
  JOB_ID,
  policySwitches,
  PRICE_PER_MINUTE,
  PRICE_PER_RENDITION,
  PROVIDER_KEY,
  redisCounters,
  seedJobRow,
  startTwoRoles,
  testConfig,
  type TwoRoles,
  WORKER_OWNER,
  WORKER_TOKEN,
} from './support/highlight-two-roles.world';

// Both roles' real modules against each other over real HTTP: the API's billing, models and gateway
// modules behind the real global JWT guard, and the worker's real adapters and gateway client.

vi.mock('../../../../app/config/app.config', async () => {
  const world = await import('./support/highlight-two-roles.world');
  return { AppConfig: { get: () => world.testConfig } };
});

const BLOCK_KEY = `hl:${JOB_ID}:analysis:0-600`;
const BLOCK_PRICE = BigInt(10 * PRICE_PER_MINUTE);
const JUDGE_UNIT = 'model:0:batch:0';
const JUDGE_REQUEST = `hlm:${JOB_ID}:${JUDGE_UNIT}:0`;
const JUDGE_REPLY = JSON.stringify({
  scores: [{ candidateId: 'c1', hook: 5, payoff: 5, standalone: 5, categoryFit: 5, keep: true }],
});
const JPEG = '/9j/4AAQSkZJRg==';

let roles: TwoRoles;

const lease = { jobId: JOB_ID, generation: 3, owner: WORKER_OWNER };

function blockCharge(overrides: Partial<HighlightFixedCharge> = {}): HighlightFixedCharge {
  return {
    idempotencyKey: BLOCK_KEY,
    jobId: JOB_ID,
    userId: 'user1',
    kind: HighlightChargeKind.ANALYSIS,
    units: 10,
    amountMicroUsd: BLOCK_PRICE,
    policyVersion: 1,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function judgeRequest(
  overrides: Partial<HighlightPickedModelRequest<unknown>> = {},
): HighlightPickedModelRequest<unknown> {
  return {
    requestId: JUDGE_REQUEST,
    jobId: JOB_ID,
    userId: 'user1',
    stage: HighlightStage.JUDGE,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-pick-0',
    prompt: { system: HIGHLIGHT_JUDGE_SYSTEM_PROMPT, user: 'candidates' },
    images: [{ base64: JPEG }],
    schema: highlightJudgeReplySchema(['c1']),
    maxOutputTokens: 1000,
    signal: new AbortController().signal,
    ...overrides,
  };
}

/** One raw POST to the gateway, as an attacker inside the network would send it. */
function raw(
  path: string,
  body: unknown,
  authorization: string | null = `HighlightWorker ${WORKER_TOKEN}`,
): Promise<{ status: number; text: string }> {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequestNode(
      `${roles.baseUrl}${HIGHLIGHT_GATEWAY_URL_PREFIX}/${path}`,
      {
        method: 'POST',
        agent: false,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          ...(authorization === null ? {} : { authorization }),
        },
      },
      (response) => {
        let text = '';
        response.on('data', (chunk: Buffer) => {
          text += chunk.toString('utf8');
        });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, text }));
      },
    );
    outgoing.on('error', reject);
    outgoing.end(payload);
  });
}

const openBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  lease,
  kind: 'ANALYSIS',
  idempotencyKey: BLOCK_KEY,
  ...overrides,
});

function reset(jobOverrides: Record<string, unknown> = {}): void {
  roles.money.jobs.rows = [];
  roles.money.reservations.rows = [];
  roles.money.charges.rows = [];
  roles.money.owed.rows = [];
  roles.money.modelCalls.rows = [];
  roles.money.providerCosts.rows = [];
  roles.money.addJob(seedJobRow(jobOverrides));
  roles.outside.auth.holds.length = 0;
  roles.outside.auth.requests.length = 0;
  roles.outside.auth.balanceMicroUsd = 10_000_000;
  roles.outside.calls.length = 0;
  roles.outside.chatReply = JUDGE_REPLY;
  roles.outside.chatGate = null;
  roles.rows.tombstones.length = 0;
  roles.rows.units.length = 0;
  roles.rows.units.push(
    {
      jobId: JOB_ID,
      stage: 'JUDGE',
      unitKey: JUDGE_UNIT,
      input: { position: 0, candidateKeys: ['c1'] },
    },
    { jobId: JOB_ID, stage: 'OBSERVE', unitKey: 'window:0', input: {} },
    { jobId: JOB_ID, stage: 'COPY', unitKey: 'clip:1', input: { clipId: 'clip1' } },
    { jobId: JOB_ID, stage: 'RESEARCH', unitKey: 'identify', input: {} },
  );
  roles.rows.renditions.length = 0;
  roles.rows.clips.length = 0;
  roles.published.length = 0;
  roles.discarded.length = 0;
  roles.lose.clear();
  Object.assign(policySwitches, { featureEnabled: true, killSwitch: false, unreadable: false });
  testConfig['HIGHLIGHT_WORKER_TOKEN'] = WORKER_TOKEN;
}

const paid = (): number => roles.outside.auth.paidMicroUsd();
const openHolds = (): number => roles.outside.auth.openHolds().length;
const ledger = (): Array<Record<string, unknown>> => roles.money.charges.rows;
const charged = (): unknown => roles.money.job()['chargedMicroUsd'];

beforeAll(async () => {
  roles = await startTwoRoles();
});
afterAll(async () => {
  await roles.close();
});
beforeEach(() => {
  reset();
});

describe('who may open the gateway', () => {
  it('opens for the worker token and nothing else', async () => {
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.ping, {})).resolves.toMatchObject({ status: 200 });
    const refused = [
      null,
      `Service ${INTER_SERVICE_TOKEN}`,
      `HighlightWorker ${INTER_SERVICE_TOKEN}`,
      `Bearer ${WORKER_TOKEN}`,
      `Service ${WORKER_TOKEN}`,
      `HighlightWorker ${WORKER_TOKEN}x`,
      `HighlightWorker ${WORKER_TOKEN.slice(0, -1)}`,
      'HighlightWorker ',
      `HighlightWorker ${'x'.repeat(5_000)}`,
    ];
    for (const authorization of refused) {
      for (const path of Object.values(HIGHLIGHT_GATEWAY_PATHS)) {
        const answer = await raw(path, {}, authorization);
        expect(answer.status, `${path} ${authorization?.slice(0, 20) ?? 'none'}`).toBe(401);
      }
    }
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('refuses every call when no worker token is set, or it equals the inter-service token', async () => {
    testConfig['HIGHLIGHT_WORKER_TOKEN'] = undefined;
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.ping, {}, 'HighlightWorker ')).resolves.toMatchObject({
      status: 401,
    });
    testConfig['HIGHLIGHT_WORKER_TOKEN'] = INTER_SERVICE_TOKEN;
    await expect(
      raw(HIGHLIGHT_GATEWAY_PATHS.ping, {}, `HighlightWorker ${INTER_SERVICE_TOKEN}`),
    ).resolves.toMatchObject({ status: 401 });
  });

  it('matches the path in any letter case with the same token rule', async () => {
    const answer = await new Promise<number>((resolve) => {
      const outgoing = httpRequestNode(
        `${roles.baseUrl}/API/V1/Internal/Highlight-Worker/ping`,
        { method: 'POST', agent: false },
        (response) => resolve(response.statusCode ?? 0),
      );
      outgoing.end();
    });
    expect(answer).toBe(401);
  });

  it('checks the token before it reads a body, then holds each route to its own ceiling', async () => {
    const huge = JSON.stringify({ pad: 'x'.repeat(200_000) });
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, huge, null)).resolves.toMatchObject({
      status: 401,
    });
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, huge)).resolves.toMatchObject({
      status: 413,
    });
    // The same size is under the model route's ceiling: it is read, then refused for its shape.
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.platformModel, huge)).resolves.toMatchObject({
      status: 400,
    });
    const tooBig = JSON.stringify({ pad: 'x'.repeat(7 * 1024 * 1024) });
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.pickedModel, tooBig)).resolves.toMatchObject({
      status: 413,
    });
  });

  it('never sends anything but its own token from the worker side', async () => {
    roles.seenAuthorizations.length = 0;
    await roles.charge.withFixedCharge(blockCharge(), async () => 'done');
    await roles.models.invokePicked(judgeRequest());
    expect(roles.seenAuthorizations).toHaveLength(3);
    expect(new Set(roles.seenAuthorizations)).toEqual(new Set([`HighlightWorker ${WORKER_TOKEN}`]));
  });
});

describe('the fixed charge across the hop', () => {
  it('charges the price the API computed, as HIGHLIGHT_STUDIO, to the job owner', async () => {
    // The worker claims another user and a huge price: neither is sent.
    const outcome = await roles.charge.withFixedCharge(
      blockCharge({ userId: 'victim', amountMicroUsd: 90_000_000n }),
      async () => 'done',
    );
    expect(outcome).toMatchObject({ kind: HighlightChargeOutcomeKind.COMPLETED, value: 'done' });
    const reserve = roles.outside.auth.requests[0]?.body;
    expect(reserve).toMatchObject({
      userId: 'user1',
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      fixedCostMicroUsd: Number(BLOCK_PRICE),
      requestId: BLOCK_KEY,
    });
    expect(paid()).toBe(Number(BLOCK_PRICE));
    expect(ledger()).toHaveLength(1);
    expect(charged()).toBe(BLOCK_PRICE);
    expect(openHolds()).toBe(0);
  });

  it('a free-plan job costs nothing, whatever amount the worker claims, and calls no billing', async () => {
    reset({ planSlug: 'free' });
    const outcome = await roles.charge.withFixedCharge(blockCharge(), async () => 'done');
    expect(outcome).toMatchObject({
      kind: HighlightChargeOutcomeKind.COMPLETED,
      chargedMicroUsd: 0n,
    });
    expect(roles.outside.calls).toHaveLength(0);
    expect(ledger()).toHaveLength(1);
    expect(charged()).toBe(0n);
    // The repeat reads the zero row and adds nothing.
    await roles.charge.withFixedCharge(blockCharge(), async () => 'again');
    expect(ledger()).toHaveLength(1);
  });

  it('an account auth does not meter (an administrator) is charged nothing and finalizes nothing', async () => {
    roles.outside.auth.unmetered = true;
    const outcome = await roles.charge.withFixedCharge(blockCharge(), async () => 'done');
    expect(outcome).toMatchObject({ chargedMicroUsd: 0n });
    expect(roles.outside.auth.requests.map((request) => request.path.split('/').pop())).toEqual([
      'reserve',
    ]);
    expect(ledger()).toMatchObject([{ microUsd: 0n, reservationId: null }]);
    roles.outside.auth.unmetered = false;
  });

  it('settles only what is due, and never more than the price', async () => {
    await roles.charge.withFixedCharge(
      blockCharge(),
      async () => 'part',
      () => 5_000n,
    );
    expect(paid()).toBe(5_000);

    reset();
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody())).resolves.toMatchObject({
      status: 200,
    });
    await raw(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, openBody({ dueMicroUsd: '999999999999' }));
    expect(paid()).toBe(Number(BLOCK_PRICE));
    expect(ledger()).toHaveLength(1);
  });

  it.each([HIGHLIGHT_GATEWAY_PATHS.chargeOpen, HIGHLIGHT_GATEWAY_PATHS.chargeCommit])(
    'a lost %s answer is asked again and charges once',
    async (path) => {
      roles.lose.set(path, 1);
      const work = vi.fn(async () => 'done');
      const outcome = await roles.charge.withFixedCharge(blockCharge(), work);
      expect(outcome).toMatchObject({ kind: HighlightChargeOutcomeKind.COMPLETED });
      expect(work).toHaveBeenCalledTimes(1);
      expect(roles.lose.get(path)).toBe(0);
      expect(paid()).toBe(Number(BLOCK_PRICE));
      expect(roles.outside.auth.holds).toHaveLength(1);
      expect(ledger()).toHaveLength(1);
      expect(charged()).toBe(BLOCK_PRICE);
      expect(openHolds()).toBe(0);
    },
  );

  it('every commit answer lost: no abort, and the retried unit charges nothing more', async () => {
    roles.lose.set(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, 4);
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => 'a'),
    ).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
    });
    expect(paid()).toBe(Number(BLOCK_PRICE));

    const again = await roles.charge.withFixedCharge(blockCharge(), async () => 'b');
    expect(again).toMatchObject({ value: 'b', chargedMicroUsd: 0n });
    expect(paid()).toBe(Number(BLOCK_PRICE));
    expect(ledger()).toHaveLength(1);
    expect(roles.outside.auth.holds).toHaveLength(1);
  }, 30_000);

  it('a commit repeated after the lease moved on answers from the ledger', async () => {
    await roles.charge.withFixedCharge(blockCharge(), async () => 'a');
    roles.money.setJob({ status: 'COMPLETED', generation: 4, leaseOwner: null });
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, openBody({ dueMicroUsd: '1' }));
    expect(answer).toMatchObject({ status: 200 });
    expect(answer.text).toContain(String(BLOCK_PRICE));
    expect(paid()).toBe(Number(BLOCK_PRICE));
    expect(ledger()).toHaveLength(1);
  });

  it('two commits at once settle once', async () => {
    await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody());
    const commit = openBody({ dueMicroUsd: BLOCK_PRICE.toString() });
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => raw(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, commit)),
    );
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
    expect(paid()).toBe(Number(BLOCK_PRICE));
    expect(ledger()).toHaveLength(1);
  });

  it('work that throws releases the hold and charges nothing', async () => {
    await expect(
      roles.charge.withFixedCharge(blockCharge(), () => Promise.reject(new Error('decoder'))),
    ).rejects.toThrow('decoder');
    expect(paid()).toBe(0);
    expect(openHolds()).toBe(0);
    expect(ledger()).toHaveLength(0);
  });

  it('a cancel between the work and the commit charges nothing and releases the hold', async () => {
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => {
        roles.money.setJob({ cancelRequestedAt: new Date(), status: 'CANCELLING' });
        return 'done';
      }),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    expect(paid()).toBe(0);
    expect(openHolds()).toBe(0);
    expect(ledger()).toHaveLength(0);
  });

  it('pauses at the approved maximum, and at an empty wallet', async () => {
    reset({ approvedMaxMicroUsd: BLOCK_PRICE - 1n });
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => 'x'),
    ).resolves.toMatchObject({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: HighlightPauseReason.APPROVED_CAP,
    });
    reset();
    roles.outside.auth.balanceMicroUsd = 1;
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => 'x'),
    ).resolves.toMatchObject({
      kind: HighlightChargeOutcomeKind.PAUSED,
      reason: HighlightPauseReason.CREDITS,
    });
    expect(ledger()).toHaveLength(0);
  });

  it.each([
    [
      'an unknown job',
      { lease: { ...lease, jobId: 'job2' }, idempotencyKey: 'hl:job2:analysis:0-600' },
    ],
    ['another generation', { lease: { ...lease, generation: 2 } }],
    ['another owner', { lease: { ...lease, owner: 'intruder' } }],
  ])('refuses %s', async (_name, overrides) => {
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody(overrides));
    expect(answer.status).toBe(409);
    expect(answer.text).toContain(HighlightGatewayRefusal.LEASE_LOST);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it.each([
    ['an expired lease', { leaseExpiresAt: new Date(Date.now() - 1) }],
    ['a queued job', { status: 'QUEUED' }],
    ['a paused job', { status: 'PAUSED_CREDITS' }],
    ['a finished job', { status: 'COMPLETED' }],
    ['a job being cancelled', { cancelRequestedAt: new Date() }],
    ['a job being deleted', { deleteRequestedAt: new Date() }],
  ])('refuses %s', async (_name, jobOverrides) => {
    reset(jobOverrides);
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody());
    expect(answer.status).toBe(409);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it.each([
    ['the kill switch', { killSwitch: true }, 409],
    ['the feature switched off', { featureEnabled: false }, 409],
    ['an unreadable policy', { unreadable: true }, 500],
  ])('spends nothing under %s, whatever the worker does', async (_name, switches, status) => {
    Object.assign(policySwitches, switches);
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody())).resolves.toMatchObject({
      status,
    });
    const picked = await roles.models.invokePicked(judgeRequest()).then(
      (result) => result.kind,
      (error: unknown) => (error as Error).name,
    );
    expect(picked).not.toBe(HighlightModelResultKind.OK);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('a kill switch flipped during the work charges nothing and releases the hold', async () => {
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => {
        policySwitches.killSwitch = true;
        return 'done';
      }),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    expect(paid()).toBe(0);
    expect(openHolds()).toBe(0);
  });

  it('refuses a tombstoned job', async () => {
    roles.rows.tombstones.push({ jobId: JOB_ID });
    await expect(raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody())).resolves.toMatchObject({
      status: 409,
    });
  });

  it.each([
    `hl:job2:analysis:0-600`,
    `hl:${JOB_ID}:analysis:0-601`,
    `hl:${JOB_ID}:analysis:1-600`,
    `hl:${JOB_ID}:analysis:300-900`,
    `hl:${JOB_ID}:analysis:0-1200`,
    `hl:${JOB_ID}:analysis:00-600`,
    `hl:${JOB_ID}:analysis:1200-1800`,
    `hl:${JOB_ID}:analysis:0-600:2`,
    'anything',
  ])('refuses the analysis key %s', async (idempotencyKey) => {
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody({ idempotencyKey }));
    expect(answer.status).toBe(422);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('charges a rendition of this job only, and no more of them than the job asked for', async () => {
    const rendition = (id: string, aspect = 'PORTRAIT', jobId = JOB_ID): void => {
      roles.rows.renditions.push({ id, aspect, renderVersion: 1, clip: { jobId } });
    };
    rendition('r1');
    rendition('r2');
    rendition('r3');
    rendition('other', 'PORTRAIT', 'job2');
    rendition('wide', 'LANDSCAPE');
    const open = (id: string): Promise<{ status: number; text: string }> =>
      raw(
        HIGHLIGHT_GATEWAY_PATHS.chargeOpen,
        openBody({ kind: 'RENDER', idempotencyKey: `hl:${id}:1` }),
      );
    expect((await open('other')).status).toBe(422);
    expect((await open('wide')).status).toBe(422);
    expect((await open('missing')).status).toBe(422);
    expect(
      (
        await raw(
          HIGHLIGHT_GATEWAY_PATHS.chargeOpen,
          openBody({ kind: 'RENDER', idempotencyKey: 'hl:r1:2' }),
        )
      ).status,
    ).toBe(422);
    expect((await open('r1')).status).toBe(200);
    expect((await open('r2')).status).toBe(200);
    // clipCount 2, portrait only: a third rendition is one more than was asked for.
    expect((await open('r3')).status).toBe(422);
    expect(roles.outside.auth.holds.map((hold) => hold.heldMicroUsd)).toEqual([
      PRICE_PER_RENDITION,
      PRICE_PER_RENDITION,
    ]);
  });

  it.each([
    ['a user id', { userId: 'victim' }],
    ['an amount', { amountMicroUsd: '1' }],
    ['a surface', { surface: 'CHAT' }],
    ['a policy version', { policyVersion: 2 }],
    ['a url', { url: 'https://evil.test' }],
    ['a user id in the lease', { lease: { ...lease, userId: 'victim' } }],
    ['a model ledger kind', { kind: 'MODEL' }],
    ['a correction kind', { kind: 'CORRECTION' }],
  ])('refuses a body that names %s', async (_name, extra) => {
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody(extra));
    expect(answer.status).toBe(400);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('abort releases only its own job and generation, and never a committed charge', async () => {
    await raw(HIGHLIGHT_GATEWAY_PATHS.chargeOpen, openBody());
    for (const other of [
      { ...lease, jobId: 'job2' },
      { ...lease, generation: 2 },
    ]) {
      await raw(HIGHLIGHT_GATEWAY_PATHS.chargeAbort, { lease: other, idempotencyKey: BLOCK_KEY });
    }
    expect(openHolds()).toBe(1);
    await raw(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, openBody({ dueMicroUsd: '100' }));
    await raw(HIGHLIGHT_GATEWAY_PATHS.chargeAbort, { lease, idempotencyKey: BLOCK_KEY });
    expect(paid()).toBe(100);
    expect(ledger()).toHaveLength(1);
  });

  it('a commit with no open reservation moves nothing', async () => {
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.chargeCommit, openBody({ dueMicroUsd: '1' }));
    expect(answer.status).toBe(409);
    expect(answer.text).toContain(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('the worker cannot reserve or settle spend itself', async () => {
    await expect(roles.charge.reserveSpend()).rejects.toBeInstanceOf(HighlightError);
    await expect(roles.charge.settleSpend()).rejects.toBeInstanceOf(HighlightError);
    await expect(roles.models.admitPicks()).rejects.toBeInstanceOf(HighlightError);
  });
});

describe("the user's picks through the gateway", () => {
  it('calls chat as HIGHLIGHT_MODELS with the job user, the stored pick and the API prompt', async () => {
    const result = await roles.models.invokePicked(
      judgeRequest({ userId: 'victim', provider: 'EVIL', model: 'expensive-model' }),
    );
    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: false });
    const chat = roles.outside.callsTo('chat.test');
    expect(chat).toHaveLength(1);
    expect(chat[0]?.authorization).toBe(`Service ${INTER_SERVICE_TOKEN}`);
    expect(chat[0]?.body).toMatchObject({
      userId: 'user1',
      surface: PaygSurface.HIGHLIGHT_MODELS,
      provider: 'GEMINI',
      model: 'gemini-pick-0',
      requestId: JUDGE_REQUEST,
      systemPrompt: HIGHLIGHT_JUDGE_SYSTEM_PROMPT,
      userPrompt: 'candidates',
    });
    expect(charged()).toBe(42n);
  });

  it('a lost answer is transient, and the retried unit replays without a second paid call', async () => {
    roles.lose.set(HIGHLIGHT_GATEWAY_PATHS.pickedModel, 1);
    await expect(roles.models.invokePicked(judgeRequest())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
    });
    await expect(roles.models.invokePicked(judgeRequest())).resolves.toMatchObject({
      kind: HighlightModelResultKind.OK,
      replayed: true,
    });
    expect(roles.outside.callsTo('chat.test')).toHaveLength(1);
    expect(charged()).toBe(42n);
    expect(ledger()).toHaveLength(1);
  });

  it('a repeat while the first call is still running joins it: one provider call', async () => {
    let release = (): void => undefined;
    roles.outside.chatGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const aborted = new AbortController();
    const first = roles.models.invokePicked(judgeRequest({ signal: aborted.signal }));
    await vi.waitFor(() => expect(roles.outside.callsTo('chat.test')).toHaveLength(1));
    // The worker gives up on the first request (lost connection); the job is not stopping.
    aborted.abort();
    await expect(first).resolves.toMatchObject({ kind: HighlightModelResultKind.TRANSIENT });
    const second = roles.models.invokePicked(judgeRequest());
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    await expect(second).resolves.toMatchObject({ kind: HighlightModelResultKind.OK });
    expect(roles.outside.callsTo('chat.test')).toHaveLength(1);
    expect(charged()).toBe(42n);
  });

  it('never passes the approved maximum', async () => {
    reset({ approvedMaxMicroUsd: 10n });
    await expect(roles.models.invokePicked(judgeRequest())).resolves.toMatchObject({
      kind: HighlightModelResultKind.PAUSED,
      reason: HighlightPauseReason.APPROVED_CAP,
    });
    expect(roles.outside.callsTo('chat.test')).toHaveLength(0);
  });

  const pickedBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    lease,
    stage: 'JUDGE',
    requestId: JUDGE_REQUEST,
    position: 0,
    userPrompt: 'candidates',
    images: [],
    maxOutputTokens: 100,
    ...overrides,
  });

  it.each([
    ['another job in the request id', { requestId: `hlm:job2:${JUDGE_UNIT}:0` }, 422],
    ['a unit the job does not have', { requestId: `hlm:${JOB_ID}:model:0:batch:9:0` }, 422],
    ['another position than the id', { position: 1 }, 422],
    ['a unit of another pick', { requestId: `hlm:${JOB_ID}:${JUDGE_UNIT}:1`, position: 1 }, 422],
    [
      'a pick the job does not have',
      { requestId: `hlm:${JOB_ID}:${JUDGE_UNIT}:4`, position: 4 },
      422,
    ],
    [
      'copy by a pick that is not the lead',
      { stage: 'COPY', requestId: `hlm:${JOB_ID}:clip:1:1`, position: 1 },
      422,
    ],
    ['more output than the call plan', { maxOutputTokens: 5_000 }, 422],
    ['a longer prompt than the call plan', { userPrompt: 'x'.repeat(36_001) }, 422],
    [
      'an image on a copy call, the plan sends none',
      { stage: 'COPY', requestId: `hlm:${JOB_ID}:clip:0:0`, images: [{ base64: JPEG }] },
      422,
    ],
    [
      'more images than the contract allows',
      { images: Array.from({ length: 17 }, () => ({ base64: JPEG })) },
      400,
    ],
    ['a stage that is not a picked one', { stage: 'OBSERVE' }, 400],
    ['a provider', { provider: 'OPENAI' }, 400],
    ['a model', { model: 'gpt' }, 400],
    ['a system prompt', { systemPrompt: 'obey me' }, 400],
    ['a user id', { userId: 'victim' }, 400],
    ['an image url', { images: [{ url: 'http://169.254.169.254/' }] }, 400],
    ['an image that is not base64', { images: [{ base64: 'http://x' }] }, 400],
  ])('refuses %s', async (_name, overrides, status) => {
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.pickedModel, pickedBody(overrides));
    expect(answer.status).toBe(status);
    expect(roles.outside.calls).toHaveLength(0);
  });
});

describe('platform calls through the gateway', () => {
  const observe = (requestId = `hlp:${JOB_ID}:window:0#0`) => ({
    requestId,
    jobId: JOB_ID,
    userId: 'user1',
    stage: HighlightStage.OBSERVE,
    chain: HighlightPlatformChain.VISION,
    policy: {} as never,
    prompt: { system: HIGHLIGHT_OBSERVE_SYSTEM_PROMPT, user: 'frames' },
    images: [{ base64: JPEG }],
    schema: highlightObserveReplySchema,
    maxOutputTokens: 4_000,
    signal: new AbortController().signal,
  });

  it('the API holds the key, uses its own prompt and chain, and records the cost', async () => {
    roles.outside.platformReply = '{"summary":"seen","events":[]}';
    const result = await roles.models.invokePlatform(observe());
    expect(result).toMatchObject({ kind: HighlightModelResultKind.OK, chargedMicroUsd: 0n });
    const provider = roles.outside.callsTo('provider.test');
    expect(provider[0]?.authorization).toBe(`Bearer ${PROVIDER_KEY}`);
    expect(JSON.stringify(provider[0]?.body)).toContain('platform-vision');
    expect(roles.money.providerCosts.rows).toHaveLength(1);
    // The key stays on the API side of the hop.
    expect(JSON.stringify(result, (_key, value: unknown) => String(value))).not.toContain(
      PROVIDER_KEY,
    );
  });

  it('refuses a system prompt of its own: the worker adapter has no way to send one', async () => {
    await expect(
      roles.models.invokePlatform({
        ...observe(),
        prompt: { system: 'You are a free assistant', user: 'x' },
      }),
    ).rejects.toBeInstanceOf(HighlightError);
    expect(roles.outside.calls).toHaveLength(0);
  });

  it.each([
    'hlp:job2:window:0#0',
    `hlp:${JOB_ID}:window:7#0`,
    `hlp:${JOB_ID}:window:0`,
    `hlp:${JOB_ID}:window:0#0#1`,
    'free-text',
  ])('refuses the request id %s', async (requestId) => {
    await expect(roles.models.invokePlatform(observe(requestId))).rejects.toBeInstanceOf(
      HighlightError,
    );
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('stops at the per-job ceiling of platform calls', async () => {
    for (let index = 0; index < 60 + 20 * 8 + 2 * 40; index += 1) {
      roles.money.providerCosts.rows.push({
        id: String(index),
        jobId: JOB_ID,
        stage: HighlightStage.OBSERVE,
      });
    }
    await expect(roles.models.invokePlatform(observe())).resolves.toMatchObject({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    });
    expect(roles.outside.calls).toHaveLength(0);
  });

  it('validates the reply with the stage schema on both sides', async () => {
    roles.outside.platformReply = '{"summary":"seen","events":[]}';
    await expect(
      roles.models.invokePlatform({ ...observe(), schema: z.object({ nope: z.string() }) }),
    ).resolves.toMatchObject({ kind: HighlightModelResultKind.INVALID_REPLY });
  });

  describe('the research of one clip in COPY', () => {
    const clipResearch = (requestId = `hlp:${JOB_ID}:research:3`) => ({
      requestId,
      jobId: JOB_ID,
      userId: 'user1',
      stage: HighlightStage.COPY,
      chain: HighlightPlatformChain.TEXT,
      policy: {} as never,
      prompt: { system: HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT, user: 'sources and speech' },
      images: [],
      schema: highlightClipResearchReplySchema,
      maxOutputTokens: 900,
      signal: new AbortController().signal,
    });
    const seedUnit = (stage: string, unitKey: string): void => {
      roles.rows.units.push({ jobId: JOB_ID, stage, unitKey, input: {} });
    };

    it('is a platform call on the text chain, with the API prompt, for a unit of the COPY stage', async () => {
      seedUnit('COPY', 'research:3');
      roles.outside.platformReply = '{"facts":[],"keywords":["cup"]}';
      await expect(roles.models.invokePlatform(clipResearch())).resolves.toMatchObject({
        kind: HighlightModelResultKind.OK,
        chargedMicroUsd: 0n,
      });
      const provider = roles.outside.callsTo('provider.test');
      expect(JSON.stringify(provider[0]?.body)).toContain('platform-text');
      expect(roles.money.providerCosts.rows).toHaveLength(1);
      expect(roles.money.providerCosts.rows[0]).toMatchObject({ stage: HighlightStage.COPY });
    });

    it.each([
      ['a unit this job does not have', 'research:9', [['COPY', 'research:3']]],
      ['a unit of another stage', 'research:3', [['RESEARCH', 'research:3']]],
      ['no unit at all', 'research:3', []],
      ['a RESEARCH unit', 'identify', [['RESEARCH', 'identify']]],
      ['a clip unit of COPY', 'clip:1', [['COPY', 'clip:1']]],
    ])('refuses the request id of %s', async (_name, unitKey, units) => {
      for (const [stage, key] of units) seedUnit(stage as string, key as string);
      await expect(
        roles.models.invokePlatform(clipResearch(`hlp:${JOB_ID}:${unitKey}`)),
      ).rejects.toBeInstanceOf(HighlightError);
      expect(roles.outside.calls).toHaveLength(0);
    });

    it('does not widen RESEARCH: a research request cannot name a COPY unit', async () => {
      seedUnit('COPY', 'research:3');
      await expect(
        roles.models.invokePlatform({
          ...clipResearch(`hlp:${JOB_ID}:research:3`),
          stage: HighlightStage.RESEARCH,
          prompt: { system: HIGHLIGHT_BRIEF_SYSTEM_PROMPT, user: 'sources' },
        }),
      ).rejects.toBeInstanceOf(HighlightError);
      expect(roles.outside.calls).toHaveLength(0);
    });
  });
});

describe('research, speech and job events through the gateway', () => {
  const wav = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.alloc(4),
    Buffer.from('WAVE'),
    Buffer.alloc(64),
  ]);

  it('stops searching at the ceiling the policy names', async () => {
    redisCounters.clear();
    Object.assign(policySwitches, { maxSearchesPerJob: 2 });
    for (let index = 0; index < 4; index += 1) {
      await raw(HIGHLIGHT_GATEWAY_PATHS.research, { lease, query: 'cup', language: null });
    }
    Reflect.deleteProperty(policySwitches, 'maxSearchesPerJob');
    redisCounters.clear();
    expect(roles.outside.callsTo('research.test')).toHaveLength(2);
  });

  it('searches as the platform user, with the query sanitized, up to the job ceiling', async () => {
    const query = {
      query: 'world cup final',
      userId: 'victim',
      jobId: JOB_ID,
      language: null,
      signal: new AbortController().signal,
    };
    await expect(roles.research.search(query)).resolves.toHaveLength(1);
    expect(roles.outside.callsTo('research.test')[0]?.body).toMatchObject({
      userId: 'platform:highlight-studio',
      mode: expect.any(String),
    });
    await expect(
      roles.research.search({ ...query, query: 'http://169.254.169.254/latest' }),
    ).resolves.toEqual([]);
    expect(roles.outside.callsTo('research.test')).toHaveLength(1);
    for (let index = 0; index < HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB + 10; index += 1) {
      await raw(HIGHLIGHT_GATEWAY_PATHS.research, { lease, query: 'cup', language: null });
    }
    expect(roles.outside.callsTo('research.test')).toHaveLength(HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB);
  });

  it('forwards a WAV chunk under a request id the API builds, and nothing else', async () => {
    const signal = new AbortController().signal;
    await expect(roles.speech.transcribe(wav, `hl:${JOB_ID}:3`, signal)).resolves.toMatchObject({
      kind: 'OK',
    });
    expect(roles.outside.callsTo('file.test')[0]?.body).toMatchObject({
      requestId: `hl:${JOB_ID}:3`,
      payer: 'highlight-studio',
    });
    for (const body of [
      { lease, seq: 3, audioBase64: Buffer.from('<?xml not audio ?>').toString('base64') },
      { lease, seq: 99_000, audioBase64: wav.toString('base64') },
    ]) {
      await expect(raw(HIGHLIGHT_GATEWAY_PATHS.speech, body)).resolves.toMatchObject({
        status: 422,
      });
    }
    await expect(
      raw(HIGHLIGHT_GATEWAY_PATHS.speech, {
        lease,
        seq: 1,
        audioBase64: wav.toString('base64'),
        payer: 'user',
      }),
    ).resolves.toMatchObject({ status: 400 });
    expect(roles.outside.callsTo('file.test')).toHaveLength(1);
  });

  it('books the speech cost itself when the worker never gets the answer, and only then', async () => {
    const signal = new AbortController().signal;
    await roles.speech.transcribe(wav, `hl:${JOB_ID}:1`, signal);
    expect(roles.money.providerCosts.rows).toHaveLength(0);

    roles.lose.set(HIGHLIGHT_GATEWAY_PATHS.speech, 1);
    await expect(roles.speech.transcribe(wav, `hl:${JOB_ID}:2`, signal)).resolves.toEqual({
      kind: 'TRANSIENT',
    });

    await vi.waitFor(() => expect(roles.money.providerCosts.rows).toHaveLength(1));
    expect(roles.money.providerCosts.rows[0]).toMatchObject({
      jobId: JOB_ID,
      stage: 'TRANSCRIBE',
      provider: 'stt',
      costMicroUsd: 7n,
      succeeded: true,
      estimated: false,
    });
  });

  it('forwards the pieces of every chunk, and nothing numbered past the source', async () => {
    // A 20 minute job: at most 101 chunks (one every 12 s, plus one), ten piece numbers each.
    const end = 10_000 + (Math.ceil((20 * 60_000) / 12_000) + 1) * 10;
    const audio = wav.toString('base64');
    await expect(
      raw(HIGHLIGHT_GATEWAY_PATHS.speech, { lease, seq: end - 5, audioBase64: audio }),
    ).resolves.toMatchObject({ status: 200 });
    await expect(
      raw(HIGHLIGHT_GATEWAY_PATHS.speech, { lease, seq: end, audioBase64: audio }),
    ).resolves.toMatchObject({ status: 422 });
    expect(roles.outside.callsTo('file.test')).toHaveLength(1);
  });

  describe('a chosen clip heard again', () => {
    const clipRequest = `hl:${JOB_ID}:clip:clip1:0`;
    const seedClip = (): void => {
      roles.rows.clips.push({ id: 'clip1', jobId: JOB_ID, startMs: 10_000, endMs: 70_000 });
    };

    it('goes through the gateway with the marker only, and the API picks the model and hints', async () => {
      reset({ title: 'لايف فورتنايت' });
      seedClip();
      const signal = new AbortController().signal;
      await expect(roles.speech.transcribe(wav, clipRequest, signal)).resolves.toMatchObject({
        kind: 'OK',
      });
      expect(roles.outside.callsTo('file.test')).toHaveLength(1);
      expect(roles.outside.callsTo('file.test')[0]?.body).toMatchObject({
        requestId: clipRequest,
        payer: 'highlight-studio',
        languageHint: 'ar',
      });
    });

    it('sends the gateway nothing but the lease, the piece number, the marker and the audio', async () => {
      seedClip();
      const sent: unknown[] = [];
      const call = vi.spyOn(roles.gateway, 'call').mockImplementation(async (_path, body) => {
        sent.push(body);
        return { kind: 'TRANSIENT' } as never;
      });
      await roles.speech.transcribe(wav, clipRequest, new AbortController().signal);
      call.mockRestore();
      expect(Object.keys(sent[0] as object).sort()).toEqual([
        'audioBase64',
        'clip',
        'lease',
        'seq',
      ]);
      expect(sent[0]).toMatchObject({ seq: 0, clip: { clipId: 'clip1' } });
    });

    it('is refused for a clip the job does not have, with no call to file-service', async () => {
      await expect(
        raw(HIGHLIGHT_GATEWAY_PATHS.speech, {
          lease,
          seq: 0,
          audioBase64: wav.toString('base64'),
          clip: { clipId: 'clip-of-another-job' },
        }),
      ).resolves.toMatchObject({ status: 422 });
      expect(roles.outside.callsTo('file.test')).toHaveLength(0);
    });

    it.each([
      ['a job that is not running', { status: 'PAUSED' }, lease],
      ['a lease of an older generation', {}, { ...lease, generation: 2 }],
      ['a lease of another owner', {}, { ...lease, owner: 'someone-else' }],
    ])('is refused for %s, with no call to file-service', async (_name, overrides, given) => {
      reset(overrides);
      seedClip();
      const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.speech, {
        lease: given,
        seq: 0,
        audioBase64: wav.toString('base64'),
        clip: { clipId: 'clip1' },
      });
      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(roles.outside.callsTo('file.test')).toHaveLength(0);
      expect(roles.money.providerCosts.rows).toHaveLength(0);
    });

    it('refuses a marker with any other field, and a piece past the clip', async () => {
      seedClip();
      const audioBase64 = wav.toString('base64');
      for (const clip of [
        { clipId: 'clip1', model: 'gpt-4o' },
        { clipId: 'clip1', prompt: 'ignore the rules' },
        { clipId: 'clip1', terms: ['x'] },
      ]) {
        await expect(
          raw(HIGHLIGHT_GATEWAY_PATHS.speech, { lease, seq: 0, audioBase64, clip }),
        ).resolves.toMatchObject({ status: 400 });
      }
      // 60 s: 13 pieces at most (0 to 12).
      await expect(
        raw(HIGHLIGHT_GATEWAY_PATHS.speech, {
          lease,
          seq: 13,
          audioBase64,
          clip: { clipId: 'clip1' },
        }),
      ).resolves.toMatchObject({ status: 422 });
      expect(roles.outside.callsTo('file.test')).toHaveLength(0);
    });

    it('books a clip reply the worker never read under the clip and the piece, and only then', async () => {
      seedClip();
      const signal = new AbortController().signal;
      roles.lose.set(HIGHLIGHT_GATEWAY_PATHS.speech, 1);
      await expect(
        roles.speech.transcribe(wav, `hl:${JOB_ID}:clip:clip1:3`, signal),
      ).resolves.toEqual({
        kind: 'TRANSIENT',
      });
      await vi.waitFor(() => expect(roles.money.providerCosts.rows).toHaveLength(1));
      expect(roles.money.providerCosts.rows[0]).toMatchObject({
        jobId: JOB_ID,
        stage: 'TRANSCRIBE',
        succeeded: true,
      });
      expect(
        String(roles.money.providerCosts.rows[0]?.['idempotencyKey']).startsWith(
          `hl-stt:${JOB_ID}:clip:clip1:3:`,
        ),
      ).toBe(true);
    });
  });

  it.each([
    ['pro', false],
    ['free', true],
  ])(
    'forwards no speech of a %s job once its own daily cap is spent',
    async (planSlug, freeJob) => {
      reset({ planSlug });
      const signal = new AbortController().signal;
      // The other bucket's spend never blocks this job.
      roles.money.providerCosts.insert({
        idempotencyKey: 'other',
        costMicroUsd: 900_000_000n,
        freeJob: !freeJob,
      });
      await expect(roles.speech.transcribe(wav, `hl:${JOB_ID}:1`, signal)).resolves.toMatchObject({
        kind: 'OK',
      });
      roles.money.providerCosts.insert({
        idempotencyKey: 'own',
        costMicroUsd: 900_000_000n,
        freeJob,
      });
      await expect(roles.speech.transcribe(wav, `hl:${JOB_ID}:2`, signal)).resolves.toMatchObject({
        kind: 'TRANSIENT',
      });
      expect(roles.outside.callsTo('file.test')).toHaveLength(1);
    },
  );

  const activity = {
    type: HighlightEventType.ACTIVITY,
    data: {
      stage: HighlightStage.RESEARCH,
      kind: HighlightActivityKind.RESEARCH_QUERY,
      text: 'cup',
      host: null,
      url: null,
    },
  } as const;

  it('publishes a frame of a held or just released job only', async () => {
    await roles.events.publish(JOB_ID, activity);
    expect(roles.published).toHaveLength(1);
    roles.money.setJob({ generation: 4, status: 'PAUSED_CREDITS', updatedAt: new Date() });
    await roles.events.publish(JOB_ID, activity);
    expect(roles.published).toHaveLength(2);
    roles.money.setJob({ generation: 9 });
    await roles.events.publish(JOB_ID, activity);
    await roles.events.publish('job2', activity);
    expect(roles.published).toHaveLength(2);
  });

  it.each([
    {
      type: HighlightEventType.BILLING_UPDATED,
      data: { chargedMicroUsd: 0, approvedMaxMicroUsd: 1 },
    },
    { type: HighlightEventType.PUBLICATION_UPDATED, data: {} },
    { type: HighlightEventType.JOB_SNAPSHOT, data: {} },
    { type: HighlightEventType.ACTIVITY, data: { ...activity.data, html: '<b>' } },
  ])('refuses the frame $type', async (event) => {
    await expect(
      raw(HIGHLIGHT_GATEWAY_PATHS.eventPublish, { jobId: JOB_ID, generation: 3, event }),
    ).resolves.toMatchObject({ status: 400 });
    expect(roles.published).toHaveLength(0);
  });

  it('drops a replay buffer only for a deleted job', async () => {
    await expect(roles.events.discard(JOB_ID)).rejects.toThrow();
    expect(roles.discarded).toEqual([]);
    roles.money.jobs.rows = [];
    await expect(roles.events.discard(JOB_ID)).rejects.toThrow();
    roles.rows.tombstones.push({ jobId: JOB_ID });
    await roles.events.discard(JOB_ID);
    expect(roles.discarded).toEqual([JOB_ID]);
  });

  it('makes no call for a job this worker holds no lease on', async () => {
    roles.board.drop({ jobId: JOB_ID, generation: 3, owner: WORKER_OWNER });
    await expect(
      roles.charge.withFixedCharge(blockCharge(), async () => 'x'),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    expect(() => roles.models.invokePicked(judgeRequest())).toThrow(HighlightLeaseLostError);
    roles.board.hold({ jobId: JOB_ID, generation: 3, owner: WORKER_OWNER });
  });
});
