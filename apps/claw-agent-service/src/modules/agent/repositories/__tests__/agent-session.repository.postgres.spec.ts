import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AgentSessionStatus } from '../../../../common/enums/agent-session-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { AgentSessionRepository } from '../agent-session.repository';

describe.skipIf(!specDatabaseUrl)('AgentSessionRepository on PostgreSQL', () => {
  let repository: AgentSessionRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new AgentSessionRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const start = (userId: string, over: Record<string, unknown> = {}) =>
    repository.create({
      userId,
      sessionKey: randomUUID(),
      hostname: 'host',
      platform: 'linux-x64',
      agentVersion: '1.0.0',
      ...over,
    });

  it('finds by id with child counts and by key, never returning the key with the counts', async () => {
    const userId = randomUUID();
    const session = await start(userId);
    await rows.command(userId, session.id);
    await rows.command(userId, session.id);

    const found = await repository.findById(session.id);
    expect(found?._count).toEqual({ commands: 2, repos: 0, fileEvents: 0 });
    expect(found).not.toHaveProperty('sessionKey');
    expect((await repository.findBySessionKey(session.sessionKey))?.id).toBe(session.id);
    expect(await repository.findById(randomUUID())).toBeNull();
    expect(await repository.findBySessionKey(randomUUID())).toBeNull();
  });

  it('pages the owner’s sessions newest first, filtered by status', async () => {
    const userId = randomUUID();
    const old = await start(userId, { connectedAt: at(-DAY_MS) });
    const fresh = await start(userId);
    const gone = await start(userId, {
      status: AgentSessionStatus.DISCONNECTED,
      connectedAt: at(-2 * DAY_MS),
    });
    await start(randomUUID());

    const first = await repository.findAllByUser(userId, { page: 1, pageSize: 2 });
    expect(first.total).toBe(3);
    expect(first.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    expect(first.data[0]).not.toHaveProperty('sessionKey');
    const filtered = await repository.findAllByUser(userId, {
      page: 1,
      pageSize: 10,
      status: AgentSessionStatus.DISCONNECTED,
    });
    expect(filtered.data.map((row) => row.id)).toEqual([gone.id]);
  });

  it('updates a session and its heartbeat, and refuses an unknown one', async () => {
    const { id } = await start(randomUUID(), { metadata: { kind: 'x', tags: ['a'] } });

    expect(await repository.update(id, { hostname: 'renamed' })).toMatchObject({
      hostname: 'renamed',
      metadata: { kind: 'x', tags: ['a'] },
    });
    expect((await repository.updateHeartbeat(id)).lastHeartbeatAt).toBeInstanceOf(Date);
    await expect(repository.update(randomUUID(), { hostname: 'a' })).rejects.toThrow(
      'AgentSession',
    );
    await expect(repository.updateHeartbeat(randomUUID())).rejects.toThrow('AgentSession');
  });

  it('finds stale connected sessions and expires them', async () => {
    const userId = randomUUID();
    const silent = await start(userId, { connectedAt: at(-2 * DAY_MS) });
    const late = await start(userId, { lastHeartbeatAt: at(-2 * DAY_MS) });
    const alive = await start(userId, { connectedAt: at(-3 * DAY_MS), lastHeartbeatAt: at(0) });

    const stale = (await repository.findStaleSessions(at(-DAY_MS))).map((row) => row.id);
    expect(stale).toContain(silent.id);
    expect(stale).toContain(late.id);
    expect(stale).not.toContain(alive.id);

    expect(await repository.markExpired([silent.id, late.id])).toBe(2);
    expect(await repository.markExpired([])).toBe(0);
    expect((await repository.findById(silent.id))?.status).toBe(AgentSessionStatus.EXPIRED);
    expect((await repository.findById(silent.id))?.disconnectedAt).toBeInstanceOf(Date);
    expect((await repository.findById(alive.id))?.status).toBe(AgentSessionStatus.CONNECTED);
  });

  it('lists a device’s connected sessions by latest heartbeat', async () => {
    const userId = randomUUID();
    const device = await rows.device(userId);
    const older = await start(userId, { deviceId: device.id, lastHeartbeatAt: at(-DAY_MS) });
    const newer = await start(userId, { deviceId: device.id, lastHeartbeatAt: at(0) });
    await start(userId, { deviceId: device.id, status: AgentSessionStatus.EXPIRED });

    const connected = await repository.findConnectedForDevice(device.id);
    expect(connected.map((row) => row.id)).toEqual([newer.id, older.id]);
  });
});
