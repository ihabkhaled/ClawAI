import { HttpException, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  asRedis,
  FakeRedis,
  settingsWith,
} from '../../incident-guard/__tests__/support/incident-guard.helper';
import { IncidentBudgetRepository } from '../../incident-guard/repositories/incident-budget.repository';
import { IncidentNonceRepository } from '../../incident-guard/repositories/incident-nonce.repository';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';
import {
  buildRegisterSigningText,
  buildRotateSigningText,
} from '../../incidents/utilities/incident-signature.utility';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { IncidentKeyGateManager } from '../managers/incident-key-gate.manager';
import { IncidentKeyRepository } from '../repositories/incident-key.repository';
import { IncidentKeyLookupService } from '../services/incident-key-lookup.service';
import { IncidentKeysService } from '../services/incident-keys.service';
import {
  FakeKeyTable,
  INSTALLATION_ID,
  keyRow,
  makeKeyPair,
  type TestKeyPair,
} from './support/incident-keys.helper';

const origin = { headers: {}, socket: { remoteAddress: '203.0.113.7' } };

async function make(values: Record<string, number> = {}) {
  const table = new FakeKeyTable();
  const redis = new FakeRedis();
  const settings = await settingsWith({ 'incident.registrationsPerHour': 60, ...values });
  const config = {
    isOn: vi.fn().mockResolvedValue(true),
    isEnrolled: vi.fn().mockResolvedValue(true),
  };
  const metrics = { increment: vi.fn() };
  const audit = {
    record: vi.fn(async (entry: Record<string, unknown>) => {
      table.audits.push(entry);
    }),
  };
  const repository = new IncidentKeyRepository(prismaDouble(table), audit);
  const gate = new IncidentKeyGateManager(
    config as never,
    new IncidentBudgetRepository(asRedis(redis), settings),
    new IncidentNonceRepository(asRedis(redis), settings),
    metrics,
    settings,
  );
  return {
    table,
    redis,
    config,
    audit,
    service: new IncidentKeysService(gate, repository, metrics, settings),
    lookup: new IncidentKeyLookupService(repository, settings),
  };
}

type Setup = Awaited<ReturnType<typeof make>>;

async function register(setup: Setup, userId: string, pair: TestKeyPair, signer = pair) {
  const { challenge } = await setup.service.issueChallenge(userId);
  const text = buildRegisterSigningText({
    challenge,
    installationId: INSTALLATION_ID,
    publicKey: pair.publicKey,
  });
  const dto = {
    challenge,
    installationId: INSTALLATION_ID,
    publicKey: pair.publicKey,
    signature: signer.sign(text),
  };
  return { dto, result: setup.service.register(userId, dto, origin) };
}

async function rotate(
  setup: Setup,
  userId: string,
  keyId: string,
  signers: { old: TestKeyPair; next: TestKeyPair; nextSigner?: TestKeyPair },
) {
  const { challenge } = await setup.service.issueChallenge(userId);
  const text = buildRotateSigningText({ challenge, keyId, newPublicKey: signers.next.publicKey });
  return setup.service.rotate(
    userId,
    keyId,
    {
      challenge,
      newPublicKey: signers.next.publicKey,
      oldKeySignature: signers.old.sign(text),
      newKeySignature: (signers.nextSigner ?? signers.next).sign(text),
    },
    origin,
  );
}

async function bodyOf(work: Promise<unknown>): Promise<unknown> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  return error instanceof HttpException ? error.getResponse() : error;
}

const unauthorized = {
  code: IncidentErrorCode.UNAUTHORIZED,
  message: 'Request could not be authenticated',
  statusCode: 401,
};

describe('IncidentKeysService', () => {
  beforeEach(() => {
    for (const level of ['error', 'warn', 'log'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('registers a key whose holder signed the challenge, and audits it', async () => {
    const setup = await make();
    const view = await (await register(setup, 'user-a', makeKeyPair())).result;
    expect(view).toMatchObject({ status: InstallationKeyStatus.ACTIVE });
    expect(JSON.stringify(view)).not.toContain('publicKey');
    expect(setup.table.audits).toMatchObject([{ action: 'KEY_REGISTERED', target: view.id }]);
  });

  it('refuses a proof made by another key', async () => {
    const setup = await make();
    const attempt = await register(setup, 'user-a', makeKeyPair(), makeKeyPair());
    expect(await bodyOf(attempt.result)).toEqual(unauthorized);
    expect(setup.table.rows).toHaveLength(0);
  });

  it('refuses a replayed registration, though its signature is right', async () => {
    const setup = await make();
    const { dto, result } = await register(setup, 'user-a', makeKeyPair());
    await result;
    expect(await bodyOf(setup.service.register('user-a', dto, origin))).toEqual(unauthorized);
    expect(setup.table.rows).toHaveLength(1);
  });

  it('refuses an expired challenge', async () => {
    const setup = await make({ 'incident.challengeTtlSeconds': 60 });
    const pair = makeKeyPair();
    const { challenge } = await setup.service.issueChallenge('user-a');
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ['Date'] });
    const input = { challenge, installationId: INSTALLATION_ID, publicKey: pair.publicKey };
    const dto = { ...input, signature: pair.sign(buildRegisterSigningText(input)) };
    expect(await bodyOf(setup.service.register('user-a', dto, origin))).toEqual(unauthorized);
  });

  it('refuses the challenge of another account', async () => {
    const setup = await make();
    const pair = makeKeyPair();
    const { challenge } = await setup.service.issueChallenge('user-a');
    const input = { challenge, installationId: INSTALLATION_ID, publicKey: pair.publicKey };
    const dto = { ...input, signature: pair.sign(buildRegisterSigningText(input)) };
    expect(await bodyOf(setup.service.register('user-b', dto, origin))).toEqual(unauthorized);
  });

  it('answers a key already stored the same, whoever owns it', async () => {
    const setup = await make();
    const pair = makeKeyPair();
    await (
      await register(setup, 'user-a', pair)
    ).result;
    const own = await bodyOf((await register(setup, 'user-a', pair)).result);
    const foreign = await bodyOf((await register(setup, 'user-b', pair)).result);
    expect(own).toMatchObject({ code: IncidentErrorCode.KEY_CONFLICT });
    expect(foreign).toEqual(own);
    expect(setup.table.rows).toHaveLength(1);
  });

  it('keeps at most five active keys, and a revoked one frees its place', async () => {
    const setup = await make();
    const first = await (await register(setup, 'user-a', makeKeyPair())).result;
    for (let index = 0; index < 4; index += 1) {
      await (
        await register(setup, 'user-a', makeKeyPair())
      ).result;
    }
    expect(await bodyOf((await register(setup, 'user-a', makeKeyPair())).result)).toMatchObject({
      code: IncidentErrorCode.KEY_LIMIT_REACHED,
    });
    expect(setup.table.rows).toHaveLength(5);
    await setup.service.revoke('user-a', first.id);
    await expect((await register(setup, 'user-a', makeKeyPair())).result).resolves.toBeDefined();
  });

  it('rotates with both signatures: the old key signs until its grace ends, the new one at once', async () => {
    const setup = await make({ 'incident.rotationGraceSeconds': 300 });
    const old = makeKeyPair();
    const next = makeKeyPair();
    const first = await (await register(setup, 'user-a', old)).result;
    const second = await rotate(setup, 'user-a', first.id, { old, next });
    expect(second.installationId).toBe(first.installationId);
    expect(await setup.lookup.findSigningKey(first.id, 'user-a')).not.toBeNull();
    expect(await setup.lookup.findSigningKey(second.id, 'user-a')).toMatchObject({
      publicKey: next.publicKey,
    });
    vi.useFakeTimers({ now: Date.now() + 301_000, toFake: ['Date'] });
    expect(await setup.lookup.findSigningKey(first.id, 'user-a')).toBeNull();
    expect(await setup.lookup.findSigningKey(second.id, 'user-a')).not.toBeNull();
  });

  it('answers every refused rotation with the same 401 and changes nothing', async () => {
    const setup = await make();
    const old = makeKeyPair();
    const next = makeKeyPair();
    const { id } = await (await register(setup, 'user-a', old)).result;
    const attempts = [
      () => rotate(setup, 'user-a', id, { old: makeKeyPair(), next }),
      () => rotate(setup, 'user-a', id, { old, next, nextSigner: makeKeyPair() }),
      () => rotate(setup, 'user-b', id, { old, next }),
      () => rotate(setup, 'user-a', 'cunknown00000000000000000', { old, next }),
    ];
    for (const attempt of attempts) {
      expect(await bodyOf(attempt())).toEqual(unauthorized);
    }
    expect(setup.table.rows).toMatchObject([{ id, status: InstallationKeyStatus.ACTIVE }]);
  });

  it('does not rotate a key that was already replaced or revoked', async () => {
    const setup = await make();
    const old = makeKeyPair();
    const { id } = await (await register(setup, 'user-a', old)).result;
    await rotate(setup, 'user-a', id, { old, next: makeKeyPair() });
    expect(await bodyOf(rotate(setup, 'user-a', id, { old, next: makeKeyPair() }))).toEqual(
      unauthorized,
    );
    await setup.service.revoke('user-a', id);
    expect(await bodyOf(rotate(setup, 'user-a', id, { old, next: makeKeyPair() }))).toEqual(
      unauthorized,
    );
  });

  it('leaves the old key active when the new one is already stored', async () => {
    const setup = await make();
    const old = makeKeyPair();
    const taken = makeKeyPair();
    await (
      await register(setup, 'user-b', taken)
    ).result;
    const { id } = await (await register(setup, 'user-a', old)).result;
    expect(await bodyOf(rotate(setup, 'user-a', id, { old, next: taken }))).toMatchObject({
      code: IncidentErrorCode.KEY_CONFLICT,
    });
    expect(await setup.lookup.findSigningKey(id, 'user-a')).not.toBeNull();
  });

  it('stops a revoked key at once, with the key it replaced', async () => {
    const setup = await make();
    const old = makeKeyPair();
    const first = await (await register(setup, 'user-a', old)).result;
    const second = await rotate(setup, 'user-a', first.id, { old, next: makeKeyPair() });
    await setup.service.revoke('user-a', second.id);
    expect(await setup.lookup.findSigningKey(second.id, 'user-a')).toBeNull();
    expect(await setup.lookup.findSigningKey(first.id, 'user-a')).toBeNull();
    await expect(setup.service.revoke('user-a', second.id)).resolves.toBeUndefined();
  });

  it('answers a foreign key and an unknown key the same on revoke', async () => {
    const setup = await make();
    const { id } = await (await register(setup, 'user-a', makeKeyPair())).result;
    const foreign = await bodyOf(setup.service.revoke('user-b', id));
    const unknown = await bodyOf(setup.service.revoke('user-b', 'cunknown00000000000000000'));
    expect(foreign).toMatchObject({ code: IncidentErrorCode.NOT_FOUND });
    expect(foreign).toEqual(unknown);
    expect(await setup.lookup.findSigningKey(id, 'user-a')).not.toBeNull();
    expect(await setup.service.list('user-b')).toEqual([]);
  });

  it('refuses while the switch is OFF or the account is not enrolled, with one answer', async () => {
    const setup = await make();
    setup.config.isOn.mockResolvedValue(false);
    const off = await bodyOf(setup.service.issueChallenge('user-a'));
    setup.config.isOn.mockResolvedValue(true);
    setup.config.isEnrolled.mockResolvedValue(false);
    const notEnrolled = await bodyOf(setup.service.issueChallenge('user-a'));
    expect(off).toMatchObject({ code: IncidentErrorCode.DISABLED });
    expect(notEnrolled).toEqual(off);
    expect(setup.redis.store.size).toBe(0);
  });

  it('refuses with 503 when Redis goes down between the challenge and the registration', async () => {
    const setup = await make();
    const { challenge } = await setup.service.issueChallenge('user-a');
    vi.spyOn(setup.redis, 'evalScript').mockRejectedValue(new Error('ECONNREFUSED'));
    const pair = makeKeyPair();
    const input = { challenge, installationId: INSTALLATION_ID, publicKey: pair.publicKey };
    const dto = { ...input, signature: pair.sign(buildRegisterSigningText(input)) };
    expect(await bodyOf(setup.service.register('user-a', dto, origin))).toMatchObject({
      code: IncidentErrorCode.UNAVAILABLE,
      retryAfterSeconds: expect.any(Number),
    });
    expect(setup.table.rows).toHaveLength(0);
  });

  it('answers 429 above the registration budget', async () => {
    const setup = await make({ 'incident.registrationsPerHour': 1 });
    await (
      await register(setup, 'user-a', makeKeyPair())
    ).result;
    expect(await bodyOf((await register(setup, 'user-a', makeKeyPair())).result)).toMatchObject({
      code: IncidentErrorCode.RATE_LIMITED,
    });
  });

  it('stores no key when its audit row cannot be written', async () => {
    const setup = await make();
    setup.audit.record.mockRejectedValueOnce(new Error('disk full'));
    expect(await bodyOf((await register(setup, 'user-a', makeKeyPair())).result)).toMatchObject({
      code: IncidentErrorCode.UNAVAILABLE,
    });
    expect(setup.table.rows).toHaveLength(0);
  });
});

describe('IncidentKeyLookupService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives null for a foreign, unknown, malformed or revoked key', async () => {
    const { table, lookup } = await make();
    const { id } = keyRow();
    table.rows = [keyRow()];
    expect(await lookup.findSigningKey(id, 'user-b')).toBeNull();
    expect(await lookup.findSigningKey('cunknown00000000000000000', 'user-a')).toBeNull();
    expect(await lookup.findSigningKey("' OR 1=1 --", 'user-a')).toBeNull();
    table.rows = [keyRow({ status: InstallationKeyStatus.REVOKED, revokedAt: new Date() })];
    expect(await lookup.findSigningKey(id, 'user-a')).toBeNull();
  });

  it('marks an account new until its first key is old enough', async () => {
    const { table, lookup } = await make({ 'incident.newAccountAgeHours': 24 });
    const { id } = keyRow();
    table.rows = [keyRow({ createdAt: new Date() })];
    expect(await lookup.findSigningKey(id, 'user-a')).toMatchObject({ isNewAccount: true });
    table.rows = [keyRow({ createdAt: new Date(Date.now() - 25 * 3_600_000) })];
    expect(await lookup.findSigningKey(id, 'user-a')).toMatchObject({ isNewAccount: false });
  });

  it('refuses with 503 when the database is down', async () => {
    const { table, lookup } = await make();
    vi.spyOn(table.installationKey, 'findFirst').mockRejectedValue(new Error('database down'));
    expect(await bodyOf(lookup.findSigningKey(keyRow().id, 'user-a'))).toMatchObject({
      code: IncidentErrorCode.UNAVAILABLE,
    });
  });

  it('erases the keys of one account only', async () => {
    const { table, lookup } = await make();
    table.rows = [keyRow(), keyRow({ id: 'ckeybbbbbbbbbbbbbbbbbbbbb', userId: 'user-b' })];
    expect(await lookup.deleteAllForUser('user-a')).toBe(1);
    expect(table.rows).toMatchObject([{ userId: 'user-b' }]);
  });
});
