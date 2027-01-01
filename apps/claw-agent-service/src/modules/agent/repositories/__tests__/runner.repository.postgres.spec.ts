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
import { RUNNER_METADATA_KIND } from '../../constants/runner.constants';
import { RunnerCredentialRepository } from '../runner-credential.repository';
import { RunnerRepository } from '../runner.repository';

describe.skipIf(!specDatabaseUrl)('Runner repositories on PostgreSQL', () => {
  let runners: RunnerRepository;
  let credentials: RunnerCredentialRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    runners = new RunnerRepository(database.prisma);
    credentials = new RunnerCredentialRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const runner = (userId: string, over: Record<string, unknown> = {}) =>
    rows.session(userId, {
      metadata: { kind: RUNNER_METADATA_KIND },
      lastHeartbeatAt: at(0),
      ...over,
    });

  it('lists only the owner’s fresh, connected runners and never their session key', async () => {
    const userId = randomUUID();
    const older = await runner(userId, { lastHeartbeatAt: at(-60_000) });
    const newer = await runner(userId);
    const stale = await runner(userId, { lastHeartbeatAt: at(-DAY_MS) });
    const plain = await rows.session(userId, { lastHeartbeatAt: at(0) });
    await runner(randomUUID());

    const list = await runners.listConnected(userId, at(-600_000));
    expect(list.map((row) => row.id)).toEqual([newer.id, older.id]);
    expect(list[0]).not.toHaveProperty('sessionKey');
    expect((await runners.findOwned(stale.id, userId))?.id).toBe(stale.id);
    expect(await runners.findOwned(newer.id, randomUUID())).toBeNull();
    expect(await runners.findOwned(plain.id, userId)).toBeNull();
    expect((await runners.findById(newer.id))?.userId).toBe(userId);
    expect(await runners.findById(plain.id)).toBeNull();
  });

  it('revives an expired runner on heartbeat, not a disconnected one', async () => {
    const userId = randomUUID();
    const expired = await runner(userId, {
      status: AgentSessionStatus.EXPIRED,
      disconnectedAt: at(0),
    });
    const revoked = await runner(userId, { status: AgentSessionStatus.DISCONNECTED });

    expect(
      await runners.touchHeartbeat(
        expired.id,
        { agentVersion: '2.0.0', platform: 'win32' },
        { status: 'compliant', reason: null },
      ),
    ).toBe(1);
    expect(await runners.findById(expired.id)).toMatchObject({
      status: AgentSessionStatus.CONNECTED,
      agentVersion: '2.0.0',
      platform: 'win32',
      runnerCompliance: 'compliant',
    });
    expect(await runners.touchHeartbeat(revoked.id, {})).toBe(0);
  });

  it('records a refusal without reviving, then a verdict, then a disconnect', async () => {
    const { id } = await runner(randomUUID(), { status: AgentSessionStatus.EXPIRED });

    await runners.recordRefusal(
      id,
      { agentVersion: '0.1.0', platform: 'aix' },
      { status: 'noncompliant', reason: 'too old' },
    );
    expect(await runners.findById(id)).toMatchObject({
      status: AgentSessionStatus.EXPIRED,
      agentVersion: '0.1.0',
      runnerCompliance: 'noncompliant',
      runnerComplianceReason: 'too old',
    });
    await runners.recordCompliance(id, { status: 'compliant', reason: null });
    expect((await runners.findById(id))?.runnerComplianceReason).toBeNull();
    await runners.disconnect(id);
    expect((await runners.findById(id))?.status).toBe(AgentSessionStatus.DISCONNECTED);
    await expect(runners.disconnect(randomUUID())).rejects.toThrow('AgentSession');
    await expect(
      runners.recordCompliance(randomUUID(), { status: 'compliant', reason: null }),
    ).rejects.toThrow('AgentSession');
  });

  it('issues, rotates and revokes a token that only a live runner session can use', async () => {
    const userId = randomUUID();
    const session = await runner(userId);
    const first = randomUUID();
    const second = randomUUID();

    await credentials.issue(session.id, userId, first, 'clwr_a');
    expect(await credentials.findActiveByHash(first)).toEqual({ sessionId: session.id, userId });
    await credentials.touch(session.id);
    await credentials.revoke(session.id);
    expect(await credentials.findActiveByHash(first)).toBeNull();
    await credentials.rotate(session.id, userId, second, 'clwr_b');
    expect(await credentials.findActiveByHash(first)).toBeNull();
    expect((await credentials.findActiveByHash(second))?.sessionId).toBe(session.id);
    await runners.disconnect(session.id);
    expect(await credentials.findActiveByHash(second)).toBeNull();
    await expect(credentials.touch(randomUUID())).rejects.toThrow('RunnerCredential');
  });

  it('issues through rotate for a runner without one, and ignores a non-runner session', async () => {
    const userId = randomUUID();
    const plain = await rows.session(userId);
    const hash = randomUUID();

    await credentials.rotate(plain.id, userId, hash, 'clwr_c');
    expect(await credentials.findActiveByHash(hash)).toBeNull();
    await expect(credentials.issue(plain.id, userId, randomUUID(), 'x')).rejects.toThrow();
  });
});
