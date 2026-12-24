import { HttpException, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentConfigService } from '../services/incident-config.service';
import type { IncidentConfigRow } from '../types/incident-guard.types';
import { never, settingsWith } from './support/incident-guard.helper';

const row = (key: string, value: string, version = 1): IncidentConfigRow => ({
  key,
  value,
  version,
  updatedBy: 'admin-1',
  updatedAt: new Date(0),
});

const change = {
  key: IncidentConfigKey.INGEST,
  value: 'ON',
  expectedVersion: 0,
  reason: 'turning intake on',
  actorId: 'admin-1',
};

async function make(findAll: () => Promise<IncidentConfigRow[]>, changed: unknown = null) {
  const repository = {
    findAll: vi.fn(findAll),
    change: vi.fn().mockResolvedValue(changed),
  };
  const service = new IncidentConfigService(
    repository as never,
    await settingsWith({ 'incident.configCacheSeconds': 5, 'incident.limiterTimeoutMs': 50 }),
  );
  return { repository, service };
}

async function codeOf(work: Promise<unknown>): Promise<unknown> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  return error instanceof HttpException ? error.getResponse() : error;
}

const unavailable = { code: IncidentErrorCode.UNAVAILABLE, statusCode: 503 };

describe('IncidentConfigService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is OFF for every switch, with nobody enrolled, on an empty table', async () => {
    const { service } = await make(async () => []);
    for (const key of Object.values(IncidentConfigKey)) {
      expect(await service.isOn(key)).toBe(false);
    }
    expect(await service.isEnrolled('user-a')).toBe(false);
    expect((await service.list()).every((view) => view.version === 0)).toBe(true);
  });

  it.each(['on', 'true', '1', ' ON', ''])(
    'reads the odd stored value "%s" as OFF',
    async (value) => {
      const { service } = await make(async () => [row(IncidentConfigKey.INGEST, value)]);
      expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(false);
    },
  );

  it('enrols exactly the listed accounts, or everyone', async () => {
    const listed = await make(async () => [row(IncidentConfigKey.ENROLLED_USERS, 'user-a,user-b')]);
    expect(await listed.service.isEnrolled('user-b')).toBe(true);
    expect(await listed.service.isEnrolled('user')).toBe(false);
    expect(await listed.service.isEnrolled('')).toBe(false);
    const everyone = await make(async () => [row(IncidentConfigKey.ENROLLED_USERS, '*')]);
    expect(await everyone.service.isEnrolled('anyone')).toBe(true);
  });

  it('refuses with 503 when the table cannot be read', async () => {
    const { service } = await make(async () => {
      throw new Error('database down');
    });
    expect(await codeOf(service.isOn(IncidentConfigKey.INGEST))).toMatchObject(unavailable);
    expect(await codeOf(service.isEnrolled('user-a'))).toMatchObject(unavailable);
    expect(await codeOf(service.list())).toMatchObject(unavailable);
  });

  it('refuses when the table is too slow, then reads again on the next request', async () => {
    const { service, repository } = await make(async () => [row(IncidentConfigKey.INGEST, 'ON')]);
    repository.findAll.mockImplementationOnce(() => never<IncidentConfigRow[]>());
    expect(await codeOf(service.isOn(IncidentConfigKey.INGEST))).toMatchObject(unavailable);
    expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(true);
  });

  it('shares one read between requests and serves it only inside the cache time', async () => {
    vi.useFakeTimers();
    const { service, repository } = await make(async () => [row(IncidentConfigKey.INGEST, 'ON')]);
    await Promise.all([
      service.isOn(IncidentConfigKey.INGEST),
      service.isOn(IncidentConfigKey.INGEST),
    ]);
    expect(repository.findAll).toHaveBeenCalledTimes(1);

    repository.findAll.mockResolvedValue([row(IncidentConfigKey.INGEST, 'OFF', 2)]);
    vi.setSystemTime(Date.now() + 4999);
    expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(true);
    vi.setSystemTime(Date.now() + 1);
    expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(false);
  });

  it('never falls back to an old ON when the table becomes unreadable', async () => {
    vi.useFakeTimers();
    const { service, repository } = await make(async () => [row(IncidentConfigKey.INGEST, 'ON')]);
    expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(true);
    repository.findAll.mockRejectedValue(new Error('database down'));
    vi.setSystemTime(Date.now() + 5000);
    expect(await codeOf(service.isOn(IncidentConfigKey.INGEST))).toMatchObject(unavailable);
  });

  it('honours its own change at once, also over a read that started before it', async () => {
    let finishOldRead: (rows: IncidentConfigRow[]) => void = () => undefined;
    const { service, repository } = await make(
      async () => [row(IncidentConfigKey.INGEST, 'OFF', 2)],
      row(IncidentConfigKey.INGEST, 'OFF', 2),
    );
    repository.findAll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOldRead = resolve;
        }),
    );
    const early = service.isOn(IncidentConfigKey.INGEST);
    await service.update({ ...change, value: 'OFF', expectedVersion: 1 });
    finishOldRead([row(IncidentConfigKey.INGEST, 'ON')]);
    await early;
    expect(await service.isOn(IncidentConfigKey.INGEST)).toBe(false);
  });

  it('returns the changed row, and a conflict when the version moved', async () => {
    const { service, repository } = await make(async () => [], row(IncidentConfigKey.INGEST, 'ON'));
    expect(await service.update(change)).toMatchObject({ value: 'ON', version: 1 });
    repository.change.mockResolvedValue(null);
    expect(await codeOf(service.update(change))).toMatchObject({
      code: IncidentErrorCode.VERSION_CONFLICT,
    });
  });

  it.each([
    [IncidentConfigKey.INGEST, 'yes'],
    [IncidentConfigKey.ENROLLED_USERS, 'user-a,'],
    [IncidentConfigKey.ENROLLED_USERS, 'user a'],
    [IncidentConfigKey.ENROLLED_USERS, Array.from({ length: 501 }, () => 'u').join(',')],
  ])('does not store a wrong value for %s', async (key, value) => {
    const { service, repository } = await make(async () => []);
    expect(await codeOf(service.update({ ...change, key, value }))).toMatchObject({
      code: IncidentErrorCode.REQUEST_INVALID,
    });
    expect(repository.change).not.toHaveBeenCalled();
  });
});
