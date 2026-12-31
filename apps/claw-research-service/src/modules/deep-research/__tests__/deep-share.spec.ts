import { request } from 'node:http';
import { type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler';
import { RolesGuard } from '@claw/shared-auth';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepShareOwnerClient } from '../clients/deep-share-owner.client';
import { DeepJobEventsService } from '../services/deep-job-events.service';
import { DeepShareSuspensionConsumer } from '../consumers/deep-share-suspension.consumer';
import { DeepShareAdminController } from '../controllers/deep-share-admin.controller';
import { DeepShareController } from '../controllers/deep-share.controller';
import { PublicDeepShareController } from '../controllers/public-deep-share.controller';
import { ResearchJobShareRepository } from '../repositories/research-job-share.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepShareThrottleGuard } from '../guards/deep-share-throttle.guard';
import { DeepShareService } from '../services/deep-share.service';
import { hashShareToken } from '../utilities/deep-share.utility';
import { makeJob } from './deep-research-harness';
import { FakeUserGuard } from './deep-share.fixture';

/**
 * The share routes through a real HTTP app: permission guard, pipes, throttler and exception filter, with the
 * real service over in-memory rows. The threats: guessing, a stopped or replaced or expired link, a removed
 * job, another user, private fields, flooding.
 */

const SECRET = 'a'.repeat(64);
type Row = {
  id: string;
  jobId: string;
  tokenHash: string;
  expiresAt: Date | null;
  createdAt: Date;
};
const rows = new Map<string, Row>();
let job = makeJob();

const shareRepository = {
  replace: vi.fn(async (jobId: string, tokenHash: string, expiresAt: Date | null, now: Date) => {
    const row = { id: 'share-1', jobId, tokenHash, expiresAt, createdAt: now };
    rows.set(jobId, row);
    return row;
  }),
  findByJob: vi.fn(async (jobId: string) => rows.get(jobId) ?? null),
  deleteByJob: vi.fn(async (jobId: string) => {
    rows.delete(jobId);
  }),
  findReadable: vi.fn(async (tokenHash: string) => {
    const row = [...rows.values()].find((r) => r.tokenHash === tokenHash);
    return row === undefined ||
      job.deletedAt !== null ||
      job.removal !== null ||
      blocks.has(row.jobId)
      ? null
      : { ...row, job };
  }),
  findJobIdByTokenHash: vi.fn(
    async (tokenHash: string) =>
      [...rows.values()].find((r) => r.tokenHash === tokenHash)?.jobId ?? null,
  ),
  isBlocked: vi.fn(async (jobId: string) => blocks.has(jobId)),
  takeDown: vi.fn(async (jobId: string) => {
    if (jobId !== job.id) {
      return { removed: false, blocked: false };
    }
    blocks.add(jobId);
    return { removed: rows.delete(jobId), blocked: true };
  }),
  readRevision: vi.fn(async (_jobId: string, revision: number) => revisions.get(revision) ?? null),
  readSources: vi.fn(async () => sourceRows()),
  deleteByUser: vi.fn(async (userId: string) => {
    if (userId === job.userId) {
      rows.clear();
    }
  }),
};
const blocks = new Set<string>();
const revisions = new Map<number, string>();
const jobs = {
  findOwned: vi.fn(async (id: string, userId: string) =>
    id === job.id && userId === job.userId ? job : null,
  ),
};
const source = (over: object): object => ({
  url: 'https://example.org/a',
  host: 'example.org',
  title: 'A page',
  citationIndex: 1,
  fetched: true,
  snippet: 'PRIVATE-SNIPPET',
  query: 'PRIVATE-QUERY',
  note: 'PRIVATE-NOTE',
  ...over,
});
const sourceRows = (): object[] => [
  source({}),
  source({ url: 'javascript:alert(1)' }),
  source({ url: 'https://name:pw@example.net/p?access_token=abc123&page=2' }),
];
const settings = new Map<string, unknown>();
const reader = {
  get: (definition: { key: string; default: unknown }) =>
    settings.has(definition.key) ? settings.get(definition.key) : definition.default,
};
const handlers = new Map<string, (event: unknown) => Promise<void>>();
const rabbit = {
  publishConfirmed: vi.fn(async () => undefined),
  subscribe: vi.fn(async (pattern: string, handler: (event: unknown) => Promise<void>) => {
    handlers.set(pattern, handler);
  }),
};
const adapter = { getEntitlements: vi.fn() };
const owners = { isBlocked: vi.fn(async (_userId: string) => false) };

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100_000 }])],
  controllers: [DeepShareController, DeepShareAdminController, PublicDeepShareController],
  providers: [
    DeepShareService,
    { provide: ResearchJobRepository, useValue: jobs },
    { provide: ResearchJobShareRepository, useValue: shareRepository },
    { provide: DeepShareOwnerClient, useValue: owners },
    { provide: CachedSettingsReader, useValue: reader },
    { provide: RabbitMQService, useValue: rabbit },
    DeepShareThrottleGuard,
    DeepShareSuspensionConsumer,
    DeepJobEventsService,
    Reflector,
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    PermissionGuard,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class ShareTestModule {}

/** The in-memory counter keeps its hits apart from its keys: both go, or one test counts against the next. */
function forgetThrottleCounts(storage: ThrottlerStorage): void {
  const counts = storage as unknown as Record<'storage' | 'hitExpirations', Map<string, unknown>>;
  counts.storage.clear();
  counts.hitExpirations.clear();
}

describe('deep research private links over HTTP', () => {
  let app: INestApplication;
  let base: string;

  const call = async (
    method: string,
    path: string,
    body?: object,
    user?: string,
    role = 'USER',
  ): Promise<{ status: number; text: string; headers: Headers }> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(user === undefined ? {} : { authorization: `Bearer ${user}:${role}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  const owner = (): string => job.userId;
  const sharePath = (): string => `/research/deep/jobs/${job.id}/share`;
  const adminStop = (role: string, id = job.id): ReturnType<typeof call> =>
    call('DELETE', `/research/deep/admin/jobs/${id}/share`, undefined, 'someone', role);
  const adminTakeDown = (token: string, role = 'ADMIN'): ReturnType<typeof call> =>
    call('POST', '/research/deep/admin/shares/takedown', { token }, 'someone', role);
  /** The request line exactly as written: `fetch` would tidy the backslash and the hash away. */
  const rawRead = (path: string, token: string): Promise<number> =>
    new Promise((resolve, reject) => {
      const { hostname, port } = new URL(base);
      const sent = request(
        { hostname, port, path, method: 'POST', headers: { 'content-type': 'application/json' } },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      sent.on('error', reject);
      sent.end(JSON.stringify({ token }));
    });
  const create = async (expiresInHours: number | null = null): Promise<string> => {
    const answer = await call('POST', sharePath(), { expiresInHours }, owner());
    expect(answer.status).toBe(200);
    return (JSON.parse(answer.text) as { token: string }).token;
  };
  const read = (token: string): ReturnType<typeof call> =>
    call('POST', '/research/deep/shared', { token });

  beforeAll(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ ENCRYPTION_KEY: SECRET } as never);
    const module = await Test.createTestingModule({ imports: [ShareTestModule] }).compile();
    app = module.createNestApplication();
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    forgetThrottleCounts(app.get(ThrottlerStorage));
    rows.clear();
    blocks.clear();
    revisions.clear();
    rabbit.publishConfirmed.mockClear();
    settings.clear();
    settings.set('research.deepShare.enabled', true);
    owners.isBlocked.mockReset().mockResolvedValue(false);
    job = makeJob({
      status: ResearchJobStatus.COMPLETED,
      topic: 'PRIVATE-QUESTION',
      title: 'PRIVATE-TITLE',
      focus: 'PRIVATE-FOCUS',
      costMicroUsd: 987_654n,
      priceMicroUsd: 1_234_567n,
      reportProvider: 'PRIVATE-PROVIDER',
      reportMarkdown: '# Findings',
      reportRevision: 0,
      reportExpiresAt: null,
      deletedAt: null,
      removal: null,
    });
    adapter.getEntitlements.mockResolvedValue({
      permissions: [Permission.RESEARCH_USE],
    });
  });

  it('gives an anonymous reader the report and web sources, and nothing private', async () => {
    const token = await create();
    const answer = await read(token);

    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toEqual({
      state: 'finished',
      reportMarkdown: '# Findings',
      pagesRead: job.pagesRead,
      sourcesFound: job.sourcesFound,
      sources: [
        { url: 'https://example.org/a', host: 'example.org', title: 'A page', citationIndex: 1 },
        {
          url: 'https://example.net/p?page=2',
          host: 'example.org',
          title: 'A page',
          citationIndex: 1,
        },
      ],
      expiresAt: null,
      edited: false,
      revision: 0,
      translationEnabled: false,
    });
    expect(answer.text).not.toMatch(/PRIVATE|987654|1234567|MicroUsd/u);
    expect(answer.text).not.toContain(job.userId);
    expect(answer.headers.get('cache-control')).toBe('private, no-store');
    expect(answer.headers.get('x-robots-tag')).toContain('nosnippet');
    expect(answer.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('keeps only the keyed hash of a 256-bit token', async () => {
    const token = await create();

    expect(token).toMatch(/^[\w-]{43}$/u);
    expect(rows.get(job.id)?.tokenHash).toBe(hashShareToken(token, SECRET));
    expect(JSON.stringify([...rows.values()])).not.toContain(token);
    const status = await call('GET', sharePath(), undefined, owner());
    expect(status.text).not.toContain(token);
  });

  it('answers guessed, malformed, stopped, replaced, expired and removed links with one 404', async () => {
    const first = await create(2);
    const second = await create(2);
    const refusals = [await read('x'.repeat(43)), await read('../etc'), await read(first)];

    rows.get(job.id)!.expiresAt = new Date(Date.now() - 1);
    refusals.push(await read(second));

    const third = await create();
    job = { ...job, reportExpiresAt: new Date(Date.now() - 1) };
    refusals.push(await read(third));
    job = { ...job, reportExpiresAt: null, deletedAt: new Date() };
    refusals.push(await read(third));
    job = { ...job, deletedAt: null };

    expect((await call('DELETE', sharePath(), undefined, owner())).status).toBe(204);
    refusals.push(await read(third));

    for (const answer of refusals) {
      expect(answer.status).toBe(404);
      expect(JSON.parse(answer.text)).toMatchObject({ code: 'DEEP_SHARE_NOT_FOUND' });
      expect(answer.headers.get('cache-control')).toBe('private, no-store');
    }
  });

  it('refuses another user and an anonymous caller on the owner routes', async () => {
    await create();
    for (const method of ['GET', 'POST', 'DELETE']) {
      const body = method === 'POST' ? { expiresInHours: null } : undefined;
      expect((await call(method, sharePath(), body, 'intruder')).status).toBe(404);
      expect((await call(method, sharePath(), body)).status).toBeGreaterThanOrEqual(401);
    }
    expect(rows.size).toBe(1);
  });

  it('refuses a lifetime it does not offer and unknown body fields', async () => {
    expect((await call('POST', sharePath(), { expiresInHours: 9_999 }, owner())).status).toBe(400);
    expect(
      (await call('POST', sharePath(), { expiresInHours: null, userId: 'x' }, owner())).status,
    ).toBe(400);
    expect((await call('POST', '/research/deep/shared', { token: 1 })).status).toBe(400);
  });

  it('shows a running job as it goes, without saying why it waits', async () => {
    job = { ...job, status: ResearchJobStatus.PAUSED_BUDGET, reportMarkdown: null };
    const token = await create();

    expect(JSON.parse((await read(token)).text)).toMatchObject({
      state: 'waiting',
      reportMarkdown: null,
    });
  });

  it('is off until the setting is turned on, and off takes every link down', async () => {
    const token = await create();
    settings.delete('research.deepShare.enabled');

    expect((await read(token)).status).toBe(404);
    expect((await call('POST', sharePath(), { expiresInHours: null }, owner())).status).toBe(404);
    const status = await call('GET', sharePath(), undefined, owner());
    expect(JSON.parse(status.text)).toMatchObject({ available: false, active: false });
    expect((await call('DELETE', sharePath(), undefined, owner())).status).toBe(204);
  });

  it("takes a suspended owner's link down on the read when the event never arrived", async () => {
    const token = await create();
    expect((await read(token)).status).toBe(200);
    owners.isBlocked.mockResolvedValue(true);
    const answer = await read(token);
    expect(answer.status).toBe(404);
    expect(answer.text).not.toContain('# Findings');
    expect(owners.isBlocked).toHaveBeenLastCalledWith(owner());
    // Lifting the suspension does not bring the link back.
    owners.isBlocked.mockResolvedValue(false);
    expect((await read(token)).status).toBe(404);
  });

  it('asks about the owner only for a link that is otherwise live', async () => {
    expect((await read('A'.repeat(43))).status).toBe(404);
    expect(owners.isBlocked).not.toHaveBeenCalled();
  });

  it('takes the links down when the account is suspended', async () => {
    const token = await create();
    await handlers.get('user.deactivated')!({ userId: owner(), deactivatedBy: 'admin' });

    expect((await read(token)).status).toBe(404);
  });

  it('lets an administrator, and only one, stop a link by job id and says what it did', async () => {
    const token = await create();

    expect((await adminStop('USER')).status).toBe(403);
    expect((await read(token)).status).toBe(200);
    expect(JSON.parse((await adminStop('ADMIN')).text)).toEqual({ removed: true, blocked: true });
    expect((await read(token)).status).toBe(404);
    expect(JSON.parse((await adminStop('ADMIN')).text)).toEqual({ removed: false, blocked: true });
    expect(JSON.parse((await adminStop('ADMIN', 'no-such-job')).text)).toEqual({
      removed: false,
      blocked: false,
    });
  });

  it('takes a reported link down by its token, for good, and audits it', async () => {
    const token = await create();

    expect((await adminTakeDown(token, 'USER')).status).toBe(403);
    expect(JSON.parse((await adminTakeDown('z'.repeat(43))).text)).toEqual({
      removed: false,
      blocked: false,
    });
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
    expect(JSON.parse((await adminTakeDown(token)).text)).toEqual({ removed: true, blocked: true });
    expect((await read(token)).status).toBe(404);
    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(
      'audit.event',
      expect.objectContaining({
        userId: 'someone',
        resourceId: job.id,
        details: { event: 'share_takedown', removed: true },
      }),
    );
    expect(JSON.stringify(rabbit.publishConfirmed.mock.calls)).not.toContain(token);
  });

  it('never lets the owner share a taken-down job again', async () => {
    await adminTakeDown(await create());
    await call('DELETE', sharePath(), undefined, owner());
    const again = await call('POST', sharePath(), { expiresInHours: null }, owner());

    expect(again.status).toBe(404);
    expect(rows.size).toBe(0);
    const status = await call('GET', sharePath(), undefined, owner());
    expect(JSON.parse(status.text)).toMatchObject({ available: false, active: false });
  });

  it('shows the version the owner saved, never the text they edited out', async () => {
    job = { ...job, reportMarkdown: 'As written, with a name', reportRevision: 2 };
    revisions.set(2, 'Edited report');
    const token = await create();

    expect(JSON.parse((await read(token)).text)).toMatchObject({
      reportMarkdown: 'Edited report',
    });

    revisions.clear();
    expect(JSON.parse((await read(token)).text)).toMatchObject({ reportMarkdown: null });
  });

  it('says an edited report was edited and lists only the sources its text still cites', async () => {
    const row = (n: number | null, path: string): object =>
      source({ url: `https://example.org/${path}`, citationIndex: n });
    shareRepository.readSources.mockResolvedValueOnce([
      row(1, 'numbered'),
      row(2, 'dropped'),
      row(3, 'grouped'),
      row(null, 'linked'),
      row(null, 'unused'),
    ]);
    job = { ...job, reportRevision: 1 };
    revisions.set(1, 'Kept [1] and [4, 3]. See <https://example.org/linked>.');
    const view = JSON.parse((await read(await create())).text) as {
      edited: boolean;
      sources: { url: string }[];
    };

    expect(view.edited).toBe(true);
    expect(view.sources.map((entry) => entry.url.split('/').at(-1))).toEqual([
      'numbered',
      'grouped',
      'linked',
    ]);
  });

  it.each([
    ['balanced brackets', 'https://e.example/a_(b)?access_token='],
    ['an unclosed bracket', 'https://e.example/a(?access_token='],
    ['square brackets', 'https://e.example/a[1]?sig='],
    ['a password with a bracket', 'https://me:p(w'],
    ['a markdown link', '[x](https://e.example/a_(b)?access_token='],
    ['a link after a link', '[x](https://e.example/a)](https://e.example/b)?key='],
  ])('keeps no token in an address with %s', async (_case, before) => {
    const hidden = `${'abc'}123hidden`;
    const written = before.endsWith('=') ? `${before}${hidden}` : `${before}${hidden}@e.example/a`;
    job = { ...job, reportMarkdown: `See ${written}) now.` };
    const answer = await read(await create());

    expect(answer.text).not.toContain(hidden);
    expect(answer.text).toContain(' now.');
  });

  it('leaves brackets and punctuation around a harmless address as written', async () => {
    const written =
      'See (https://e.example/a_(b)), [x](https://e.example/c?page=2) and https://e.example/d.';
    job = { ...job, reportMarkdown: written };
    const answer = await read(await create());

    expect(JSON.parse(answer.text)).toMatchObject({ reportMarkdown: written });
  });

  it('cleans a hostile report quickly', async () => {
    const many = Array.from({ length: 5_000 }, (_, index) => `token${String(index)}=1`).join('&');
    const hostile = [
      `https://example.org/?${many}`,
      'http://'.repeat(20_000),
      `https://a.example/${'('.repeat(100_000)}`,
      `https://a.example/${')'.repeat(100_000)}`,
      'http://x]('.repeat(20_000),
      `[${'1,'.repeat(100_000)}`,
    ];
    job = { ...job, reportMarkdown: hostile.join(' '), reportRevision: 1 };
    revisions.set(1, hostile.join(' '));
    const token = await create();
    const startedAt = performance.now();

    expect((await read(token)).status).toBe(200);
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it('cleans the addresses written inside the report', async () => {
    const hidden = `${'abc'}123hidden`;
    job = {
      ...job,
      reportMarkdown: [
        '## Sources',
        `- [1] A page - example.net (independent; read in full) <https://name:${hidden}@example.net/p?access_token=${hidden}&page=2>`,
        `See [this](https://example.org/x?sig=${hidden}) and <https://example.org/cb#access_token=${hidden}>.`,
        '- [2] Plain - example.org (independent; read in full) <https://example.org/a?page=3#part>',
      ].join('\n'),
    };
    const answer = await read(await create());
    const { reportMarkdown } = JSON.parse(answer.text) as { reportMarkdown: string };

    expect(reportMarkdown).not.toContain(hidden);
    expect(reportMarkdown).toContain('<https://example.net/p?page=2>');
    expect(reportMarkdown).toContain('[this](https://example.org/x)');
    expect(reportMarkdown).toContain('<https://example.org/a?page=3#part>');
  });

  it('lets the owner see and stop their link after losing the research permission', async () => {
    const token = await create();
    adapter.getEntitlements.mockRejectedValue(new Error('auth is down'));

    expect((await call('GET', sharePath(), undefined, owner())).status).toBe(200);
    expect((await call('DELETE', sharePath(), undefined, owner())).status).toBe(204);
    expect((await read(token)).status).toBe(404);
  });

  it('needs the permission to make a link', async () => {
    adapter.getEntitlements.mockResolvedValue({ permissions: [] });
    const answer = await call('POST', sharePath(), { expiresInHours: null }, owner());

    expect(answer.status).toBe(403);
    expect(rows.size).toBe(0);
  });

  it('never lets the answer that carries the token be stored', async () => {
    const answer = await call('POST', sharePath(), { expiresInHours: null }, owner());

    expect(answer.headers.get('cache-control')).toBe('private, no-store');
  });

  it('redacts keys and passwords written in the report', async () => {
    const secrets = [
      `password: ${'hunter'}2x`,
      `api_key: ${'k'.repeat(8)}1`,
      `${'s'}k-${'a1'.repeat(12)}`,
      `${'AI'}za${'b2'.repeat(17)}`,
      `${'xo'}xb-${'1234567890'}-abcdef`,
    ];
    job = { ...job, reportMarkdown: secrets.join('\n') };
    const answer = await read(await create());

    for (const secret of secrets) {
      expect(answer.text).not.toContain(secret.split(' ').at(-1));
    }
  });

  it('limits the reads of one link', async () => {
    settings.set('research.deepShare.readsPerLinkPerMinute', 3);
    const statuses: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      statuses.push((await read('l'.repeat(43))).status);
    }

    expect(statuses).toEqual([404, 404, 404, 429, 429]);
    expect((await read('m'.repeat(43))).status).toBe(404);
  });

  it('holds one address to 60 a minute however the path is spelled', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 60; index += 1) {
      statuses.push((await read(String(index).padStart(43, 'p'))).status);
    }

    expect(statuses).not.toContain(429);
    expect(await rawRead('/research/deep\\shared#', 'q'.repeat(43))).toBe(429);
    expect(await rawRead('/research/deep/shared\\#', 'r'.repeat(43))).toBe(429);
  });

  it('limits the reads of one address across links', async () => {
    settings.set('research.deepShare.readsPerAddressPerMinute', 1);
    const statuses = [await read('n'.repeat(43)), await read('o'.repeat(43))].map((a) => a.status);

    expect(statuses.at(-1)).toBe(429);
  });
});
