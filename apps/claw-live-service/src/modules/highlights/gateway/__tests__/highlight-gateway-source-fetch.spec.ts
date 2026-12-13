import 'reflect-metadata';
import { request as httpRequestNode } from 'node:http';

import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_URL_PREFIX,
} from '../constants/highlight-gateway.constants';
import {
  JOB_ID,
  policyHeight,
  policySwitches,
  redisCounters,
  seedJobRow,
  sourceFetchFake,
  startTwoRoles,
  testConfig,
  type TwoRoles,
  WORKER_OWNER,
  WORKER_TOKEN,
} from './support/highlight-two-roles.world';

// The paid fetch for a YouTube link our own server was refused on (ADR-302), across the real gateway: the API
// role's manager and routes, and the worker's adapter over them.

vi.mock('../../../../app/config/app.config', async () => {
  const world = await import('./support/highlight-two-roles.world');
  return { AppConfig: { get: () => world.testConfig } };
});

const SIGNATURE = 'secret-signature';
const lease = { jobId: JOB_ID, generation: 3, owner: WORKER_OWNER };
const signal = (): AbortSignal => new AbortController().signal;
let roles: TwoRoles;

function raw(path: string, body: unknown): Promise<{ status: number; text: string }> {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequestNode(
      `${roles.baseUrl}${HIGHLIGHT_GATEWAY_URL_PREFIX}/${path}`,
      {
        method: 'POST',
        agent: false,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          authorization: `HighlightWorker ${WORKER_TOKEN}`,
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

function reset(jobOverrides: Record<string, unknown> = {}): void {
  roles.money.jobs.rows = [];
  roles.money.addJob(seedJobRow(jobOverrides));
  roles.rows.tombstones.length = 0;
  roles.board.hold(lease);
  redisCounters.clear();
  policyHeight.value = 1080;
  Object.assign(policySwitches, { featureEnabled: true, killSwitch: false, unreadable: false });
  Object.assign(sourceFetchFake, {
    isReady: true,
    settings: { maxAttemptsPerJob: 2, quality: 720 },
    link: {
      url: `https://files.fastsaver.io/v/abc.mp4?sig=${SIGNATURE}`,
      extension: 'mp4',
      height: 720,
    },
    missesFirst: 0,
    switchOffOnMiss: false,
    linkCalls: [],
  });
  testConfig['HIGHLIGHT_WORKER_TOKEN'] = WORKER_TOKEN;
}

beforeAll(async () => {
  roles = await startTwoRoles();
});
afterAll(async () => {
  await roles.close();
});
beforeEach(() => {
  reset();
});

describe('source/fetch-ready', () => {
  it('says whether the paid fetch is ready, for a running YouTube link job', async () => {
    await expect(roles.sourceLink.isReady(lease, signal())).resolves.toBe(true);
    sourceFetchFake.isReady = false;
    await expect(roles.sourceLink.isReady(lease, signal())).resolves.toBe(false);
  });

  it.each([
    ['a lease that is not held', { generation: 9 }],
    ['another owner', { owner: 'someone-else' }],
  ])('refuses %s with a lost lease', async (_name, change) => {
    await expect(
      roles.sourceLink.isReady({ ...lease, ...change }, signal()),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
  });

  it('refuses a job that is not running', async () => {
    reset({ status: 'PAUSED' });
    await expect(roles.sourceLink.isReady(lease, signal())).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
  });

  it('is not ready (never an error) for an uploaded file, a link that is not YouTube, or a gone job', async () => {
    reset({ sourceKind: 'UPLOAD' });
    await expect(roles.sourceLink.isReady(lease, signal())).resolves.toBe(false);
    reset({ watchUrl: 'https://vimeo.com/123' });
    await expect(roles.sourceLink.isReady(lease, signal())).resolves.toBe(false);
    reset();
    roles.rows.tombstones.push({ jobId: JOB_ID });
    await expect(roles.sourceLink.isReady(lease, signal())).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
  });

  it('refuses an unknown field, and answers only a boolean', async () => {
    expect(
      (await raw(HIGHLIGHT_GATEWAY_PATHS.sourceFetchReady, { lease, userId: 'x' })).status,
    ).toBe(400);
    const answer = await raw(HIGHLIGHT_GATEWAY_PATHS.sourceFetchReady, { lease });
    expect(JSON.parse(answer.text)).toEqual({ ready: true });
  });
});

describe('source/link', () => {
  it('gives the link the paid service named, asked for this job address and the lower of the two heights', async () => {
    const link = await roles.sourceLink.link(lease, 1080, signal());
    expect(link).toEqual({
      url: `https://files.fastsaver.io/v/abc.mp4?sig=${SIGNATURE}`,
      extension: 'mp4',
      height: 720,
    });
    expect(sourceFetchFake.linkCalls).toEqual([
      { watchUrl: 'https://www.youtube.com/watch?v=abc', maxHeight: 1080 },
    ]);
    await roles.sourceLink.link(lease, 480, signal());
    expect(sourceFetchFake.linkCalls.at(-1)?.maxHeight).toBe(480);
  });

  it('never asks above the picture limit of the policy the job pinned', async () => {
    policyHeight.value = 480;
    await roles.sourceLink.link(lease, 1080, signal());
    await roles.sourceLink.link(lease, 360, signal());
    expect(sourceFetchFake.linkCalls.map((call) => call.maxHeight)).toEqual([480, 360]);
  });

  it('counts attempts per job and gives nothing past the ceiling the setting names', async () => {
    expect(await roles.sourceLink.link(lease, 720, signal())).not.toBeNull();
    expect(await roles.sourceLink.link(lease, 720, signal())).not.toBeNull();
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
  });

  it('gives nothing, and burns no attempt, while the feature is off or has no settings', async () => {
    sourceFetchFake.isReady = false;
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    sourceFetchFake.isReady = true;
    sourceFetchFake.settings = null;
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(0);
    expect([...redisCounters.keys()]).toEqual([]);
  });

  it('gives nothing when the vendor gave nothing, after using every attempt of the job', async () => {
    sourceFetchFake.link = null;
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
  });

  it('asks again after a vendor miss, and that ask is one of the job attempts', async () => {
    sourceFetchFake.missesFirst = 1;
    expect(await roles.sourceLink.link(lease, 720, signal())).not.toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
  });

  it('asks one quality lower after each miss, down to the lowest one', async () => {
    sourceFetchFake.settings = { maxAttemptsPerJob: 4, quality: 720 };
    sourceFetchFake.missesFirst = 3;
    expect(await roles.sourceLink.link(lease, 1080, signal())).not.toBeNull();
    expect(sourceFetchFake.linkCalls.map((call) => call.maxHeight)).toEqual([1080, 480, 360, 360]);
  });

  it('counts the attempts per run, so a continued job may ask again', async () => {
    reset({ startedAt: new Date('2026-12-13T10:00:00Z') });
    sourceFetchFake.link = null;
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(2);
    roles.money.jobs.rows = [];
    roles.money.addJob(seedJobRow({ startedAt: new Date('2026-12-13T12:00:00Z') }));
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(4);
  });

  it('does not ask again after a miss once the feature was switched off', async () => {
    sourceFetchFake.missesFirst = 1;
    sourceFetchFake.switchOffOnMiss = true;
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(1);
  });

  it('refuses a lost lease, a stopping job, an upload and a non-YouTube link', async () => {
    await expect(
      roles.sourceLink.link({ ...lease, owner: 'x' }, 720, signal()),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    reset({ cancelRequestedAt: new Date() });
    await expect(roles.sourceLink.link(lease, 720, signal())).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
    reset({ sourceKind: 'UPLOAD' });
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    reset({ watchUrl: 'https://vimeo.com/123' });
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
    expect(sourceFetchFake.linkCalls).toHaveLength(0);
  });

  it('is switched off with Highlight Studio itself', async () => {
    policySwitches.killSwitch = true;
    await expect(roles.sourceLink.link(lease, 720, signal())).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
  });

  it('refuses a height outside what the paid service sells, and an unknown field', async () => {
    for (const maxHeight of [0, 144, 240, 1081, 2160, 720.5, '720']) {
      expect((await raw(HIGHLIGHT_GATEWAY_PATHS.sourceLink, { lease, maxHeight })).status).toBe(
        400,
      );
    }
    expect(
      (
        await raw(HIGHLIGHT_GATEWAY_PATHS.sourceLink, {
          lease,
          maxHeight: 720,
          url: 'https://x.y/',
        })
      ).status,
    ).toBe(400);
    expect(sourceFetchFake.linkCalls).toHaveLength(0);
  });

  it('answers a shape the worker would not accept as no link, not as a link', async () => {
    sourceFetchFake.link = { url: 'https://files.fastsaver.io/a', extension: 'mp4', height: 144 };
    expect(await roles.sourceLink.link(lease, 720, signal())).toBeNull();
  });

  it('never writes the signed address to a log', async () => {
    const logged: string[] = [];
    const spies = (['log', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
    try {
      await roles.sourceLink.link(lease, 720, signal());
      sourceFetchFake.settings = null;
      await roles.sourceLink.link(lease, 720, signal());
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(logged.join('\n')).toContain('paid link');
    expect(logged.join('\n')).not.toContain(SIGNATURE);
    expect(logged.join('\n')).not.toContain('fastsaver');
  });
});
