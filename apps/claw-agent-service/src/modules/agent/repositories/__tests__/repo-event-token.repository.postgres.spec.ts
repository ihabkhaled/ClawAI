import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RefreshTokenStatus } from '../../../../common/enums/refresh-token-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { AgentEventRepository } from '../agent-event.repository';
import { AgentRepoRepository } from '../agent-repo.repository';
import { RefreshTokenRepository } from '../refresh-token.repository';

describe.skipIf(!specDatabaseUrl)('Repos, file events and refresh tokens on PostgreSQL', () => {
  let repos: AgentRepoRepository;
  let events: AgentEventRepository;
  let tokens: RefreshTokenRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repos = new AgentRepoRepository(database.prisma);
    events = new AgentEventRepository(database.prisma);
    tokens = new RefreshTokenRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps a user’s local repos, newest first, and removes them', async () => {
    const userId = randomUUID();
    const session = await rows.session(userId);
    const base = { userId, sessionId: session.id, name: 'r' };
    const old = await repos.create({ ...base, repoPath: '/a', createdAt: at(-DAY_MS) });
    const fresh = await repos.create({ ...base, repoPath: '/b' });

    const list = await repos.findAllByUser(userId, {
      page: 1,
      pageSize: 10,
      sessionId: session.id,
    });
    expect(list.total).toBe(2);
    expect(list.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    expect((await repos.findAllByUser(randomUUID(), { page: 1, pageSize: 10 })).total).toBe(0);
    expect((await repos.update(old.id, { branch: 'main', isDirty: true })).branch).toBe('main');
    expect((await repos.findById(old.id))?.isDirty).toBe(true);
    expect((await repos.delete(old.id)).id).toBe(old.id);
    expect(await repos.findById(old.id)).toBeNull();
    await expect(repos.delete(old.id)).rejects.toThrow('LocalRepo');
    await expect(repos.update(old.id, { branch: 'x' })).rejects.toThrow('LocalRepo');
  });

  it('stores file events, skipping a repeated id, and pages them for the user', async () => {
    const userId = randomUUID();
    const session = await rows.session(userId);
    const event = { userId, sessionId: session.id, eventType: 'CREATED' as const };
    const id = randomUUID();

    expect(
      await events.createMany([
        { ...event, id, filePath: '/a', createdAt: at(-DAY_MS) },
        { ...event, filePath: '/b' },
      ]),
    ).toBe(2);
    expect(await events.createMany([{ ...event, id, filePath: '/again' }])).toBe(0);
    const page = await events.findAllByUser(userId, {
      page: 1,
      pageSize: 10,
      sessionId: session.id,
    });
    expect(page.total).toBe(2);
    expect(page.data.map((row) => row.filePath)).toEqual(['/b', '/a']);
    expect((await events.findAllByUser(userId, { page: 2, pageSize: 1 })).data).toHaveLength(1);
  });

  it('rotates, revokes and purges refresh tokens', async () => {
    const device = await rows.device(randomUUID());
    const issue = (expiresAt: Date = at(DAY_MS)) =>
      tokens.create({
        deviceId: device.id,
        tokenHash: randomUUID(),
        jti: randomUUID(),
        expiresAt,
      });
    const first = await issue();
    const next = await issue();

    expect((await tokens.findByHash(first.tokenHash))?.id).toBe(first.id);
    expect((await tokens.findByJti(next.jti))?.id).toBe(next.id);
    expect(await tokens.findByHash(randomUUID())).toBeNull();
    const used = await tokens.markUsed(first.id, next.id, '10.0.0.2');
    expect(used).toMatchObject({
      status: RefreshTokenStatus.USED,
      replacedById: next.id,
      lastUsedIp: '10.0.0.2',
    });
    expect(used.usedAt).toBeInstanceOf(Date);
    expect(await tokens.revokeAllForDevice(device.id)).toBe(2);
    expect(await tokens.revokeAllForDevice(device.id)).toBe(0);

    const dead = await issue(new Date('1990-01-01T00:00:00.000Z'));
    expect(await tokens.purgeExpired(new Date('1991-01-01T00:00:00.000Z'))).toBeGreaterThanOrEqual(
      1,
    );
    expect(await tokens.findByJti(dead.jti)).toBeNull();
    expect((await tokens.findByJti(next.jti))?.status).toBe(RefreshTokenStatus.REVOKED);
    await expect(tokens.markUsed(randomUUID(), next.id, null)).rejects.toThrow('RefreshToken');
  });
});
