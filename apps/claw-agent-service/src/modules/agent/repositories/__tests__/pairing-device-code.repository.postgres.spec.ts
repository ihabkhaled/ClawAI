import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DeviceCodeStatus } from '../../../../common/enums/device-code-status.enum';
import { PairingStatus } from '../../../../common/enums/pairing-status.enum';
import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { DeviceCodeRequestRepository } from '../device-code-request.repository';
import { PairingRequestRepository } from '../pairing-request.repository';

describe.skipIf(!specDatabaseUrl)('Pairing and device-code requests on PostgreSQL', () => {
  let codes: DeviceCodeRequestRepository;
  let pairings: PairingRequestRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    codes = new DeviceCodeRequestRepository(database.prisma);
    pairings = new PairingRequestRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const code = (expiresAt: Date = at(DAY_MS)) =>
    codes.create({
      userCode: randomUUID(),
      deviceCodeHash: randomUUID(),
      deviceHint: { os: 'linux' },
      expiresAt,
    });
  const pairing = (expiresAt: Date = at(DAY_MS)) =>
    pairings.create({
      codeHash: randomUUID(),
      stateNonce: 'n',
      deviceHint: { os: 'mac' },
      expiresAt,
    });

  it('finds a device code by either code and counts offences', async () => {
    const request = await code();
    const until = new Date('2040-01-01T00:00:00.000Z');

    expect(await codes.findByHash(request.deviceCodeHash)).toEqual(request);
    expect(await codes.findByUserCode(request.userCode)).toEqual(request);
    expect(await codes.findByHash(randomUUID())).toBeNull();
    await codes.incrementOffence(request.id, until);
    expect(await codes.incrementOffence(request.id, until)).toMatchObject({
      offenceCount: 2,
      slowDownUntil: until,
    });
    await expect(codes.incrementOffence(randomUUID(), until)).rejects.toThrow('DeviceCodeRequest');
  });

  it('approves or denies a pending device code once and consumes an approved one', async () => {
    const userId = randomUUID();
    const approved = await code();
    const denied = await code();

    expect(await codes.approve(approved.id, userId, 'device-1', 'a,b')).toMatchObject({
      status: DeviceCodeStatus.APPROVED,
      approvedByUserId: userId,
      approvedDeviceId: 'device-1',
      approvedScopesCsv: 'a,b',
    });
    expect(await codes.approve(approved.id, userId, 'device-2', 'c')).toBeNull();
    expect((await codes.deny(denied.id, userId))?.status).toBe(DeviceCodeStatus.DENIED);
    expect(await codes.deny(denied.id, userId)).toBeNull();
    await codes.markConsumed(approved.id);
    await codes.markConsumed(denied.id);
    expect((await codes.findByUserCode(approved.userCode))?.status).toBe(DeviceCodeStatus.CONSUMED);
    expect((await codes.findByUserCode(denied.userCode))?.status).toBe(DeviceCodeStatus.DENIED);
  });

  it('expires only the pending device codes past their time', async () => {
    const old = await code(at(-DAY_MS));
    const fresh = await code();

    const ids = (await codes.findExpiredPending(new Date())).map((row) => row.id);
    expect(ids).toContain(old.id);
    expect(ids).not.toContain(fresh.id);
    expect(await codes.markExpired([])).toBe(0);
    expect(await codes.markExpired([old.id])).toBe(1);
    expect((await codes.findByUserCode(old.userCode))?.status).toBe(DeviceCodeStatus.EXPIRED);
  });

  it('approves, denies and consumes pairing requests', async () => {
    const userId = randomUUID();
    const approved = await pairing();
    const denied = await pairing();

    expect(await pairings.findByCodeHash(approved.codeHash)).toEqual(approved);
    expect(await pairings.approve(approved.id, userId, 'device-1', 'a')).toMatchObject({
      status: PairingStatus.APPROVED,
      approvedByUserId: userId,
    });
    expect(await pairings.approve(approved.id, userId, 'device-1', 'a')).toBeNull();
    expect((await pairings.deny(denied.id, userId))?.status).toBe(PairingStatus.DENIED);
    expect(await pairings.deny(denied.id, userId)).toBeNull();
    await pairings.markConsumed(approved.id);
    const consumed = await pairings.findByCodeHash(approved.codeHash);
    expect(consumed?.status).toBe(PairingStatus.CONSUMED);
    expect(consumed?.consumedAt).toBeInstanceOf(Date);
  });

  it('expires only the pending pairing requests past their time', async () => {
    const old = await pairing(at(-DAY_MS));
    const fresh = await pairing();

    const ids = (await pairings.findExpiredPending(new Date())).map((row) => row.id);
    expect(ids).toContain(old.id);
    expect(ids).not.toContain(fresh.id);
    expect(await pairings.markExpired([])).toBe(0);
    expect(await pairings.markExpired([old.id])).toBe(1);
    expect((await pairings.findByCodeHash(old.codeHash))?.status).toBe(PairingStatus.EXPIRED);
  });
});
