import type { Mock } from 'vitest';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentSanitizerFlag } from '../../incidents/enums/incident-sanitizer-flag.enum';
import {
  IncidentQuarantineReason,
  IncidentTrustStatus,
} from '../../incidents/enums/incident-stored.enum';
import { createLoadedSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { IncidentQuarantineRepository } from '../repositories/incident-quarantine.repository';
import { IncidentAdminService } from '../services/incident-admin.service';
import { IncidentQuarantineService } from '../services/incident-quarantine.service';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/** True when `session` is the transaction's client: only that one reaches `marker`. */
async function reachesMarker(session: unknown, marker: Mock): Promise<boolean> {
  await (session as PrismaService).orm.public.TunableSetting.all();
  return marker.mock.calls.length === 1;
}

const AT = new Date('2026-12-23T10:00:00.000Z');
const EVENT_ID = '00000000-0000-4000-8000-000000000001';
const NOT_FOUND = { response: { code: IncidentErrorCode.NOT_FOUND } };

const incident = (id: string, count: number) => ({
  id,
  fingerprint: 'f'.repeat(64),
  component: 'edit_file',
  version: '1.2.3',
  count,
  firstSeenAt: AT,
  lastSeenAt: AT,
  state: 'GROUPED',
  severity: 'MEDIUM',
  affectedVersions: ['1.2.3'],
});

async function buildAdmin() {
  const repository = {
    findIncident: vi.fn().mockResolvedValue(null),
    findIncidents: vi.fn().mockResolvedValue([]),
    findAuditRow: vi.fn().mockResolvedValue(null),
    findAuditRows: vi.fn().mockResolvedValue([]),
  };
  const config = { list: vi.fn().mockResolvedValue([]), update: vi.fn() };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new IncidentAdminService(
    repository as never,
    await createLoadedSettingsReader(),
    config as never,
    audit,
  );
  return { repository, config, audit, service };
}

describe('IncidentAdminService', () => {
  it('hides a count under the floor and shows it from the floor on', async () => {
    const { service, repository } = await buildAdmin();
    repository.findIncidents.mockResolvedValue([incident('a', 4), incident('b', 5)]);
    const page = await service.listIncidents('admin-1', { limit: 25 });
    expect(page.items.map(({ count }) => count)).toEqual([null, 5]);
  });

  it('records every read with the operator id', async () => {
    const { service, repository, audit } = await buildAdmin();
    repository.findIncident.mockResolvedValue(incident('a', 9));
    await service.listIncidents('admin-1', { limit: 25 });
    await service.readIncident('admin-1', 'a');
    await service.listAudit('admin-1', { limit: 25 });
    expect(audit.record.mock.calls.map((call) => call[0])).toEqual([
      { actorId: 'admin-1', action: IncidentAuditAction.INCIDENTS_LISTED, target: 'list' },
      { actorId: 'admin-1', action: IncidentAuditAction.INCIDENT_READ, target: 'a' },
      { actorId: 'admin-1', action: IncidentAuditAction.AUDIT_LISTED, target: 'list' },
    ]);
  });

  it('answers nothing when the read cannot be recorded', async () => {
    const { service, repository, audit } = await buildAdmin();
    repository.findIncident.mockResolvedValue(incident('a', 9));
    audit.record.mockRejectedValue(new Error('audit down'));
    await expect(service.readIncident('admin-1', 'a')).rejects.toThrow('audit down');
  });

  it('answers 404 for a missing incident or cursor', async () => {
    const { service } = await buildAdmin();
    const page = { limit: 25, cursor: 'x' };
    await expect(service.readIncident('admin-1', 'x')).rejects.toMatchObject(NOT_FOUND);
    await expect(service.listIncidents('admin-1', page)).rejects.toMatchObject(NOT_FOUND);
    await expect(service.listAudit('admin-1', page)).rejects.toMatchObject(NOT_FOUND);
  });

  it('stores the enrolment list as distinct ids and passes the version and the actor on', async () => {
    const { service, config } = await buildAdmin();
    config.update.mockResolvedValue({ version: 3 });
    await service.updateConfig('admin-1', {
      key: IncidentConfigKey.ENROLLED_USERS,
      value: ['u1', 'u2', 'u1'],
      expectedVersion: 2,
      reason: 'first cohort starts today',
    });
    expect(config.update).toHaveBeenCalledWith({
      key: IncidentConfigKey.ENROLLED_USERS,
      value: 'u1,u2',
      expectedVersion: 2,
      reason: 'first cohort starts today',
      actorId: 'admin-1',
    });
  });
});

const quarantined = {
  eventId: EVENT_ID,
  eventType: 'TOOL_CALL',
  receivedAt: AT,
  extensionVersion: '1.2.3',
  toolName: null,
  errorCode: null,
  sanitizedMessage: 'held text',
  logTail: null,
  sanitizerFlags: [IncidentSanitizerFlag.ENCODED_BLOB],
  quarantineReason: IncidentQuarantineReason.ENCODED_BLOB,
};

function buildQuarantine(found: typeof quarantined | null, updated = 1) {
  const inTransaction = vi.fn().mockResolvedValue([]);
  const prisma = {
    incidentEvent: {
      findFirst: vi.fn().mockResolvedValue(found),
      findMany: vi.fn().mockResolvedValue(found === null ? [] : [found]),
      updateMany: vi.fn().mockResolvedValue({ count: updated }),
    },
    $transaction: vi.fn(
      async (work: (transaction: unknown) => Promise<unknown>): Promise<unknown> =>
        work({ ...prisma, tunableSetting: { findMany: inTransaction } }),
    ),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const queue = { announceStored: vi.fn().mockResolvedValue(undefined) };
  const sanitizer = {
    sanitize: vi.fn().mockReturnValue({
      message: 'clean text',
      logTail: null,
      flags: [IncidentSanitizerFlag.URL_REMOVED],
      trustStatus: IncidentTrustStatus.VALIDATED,
      quarantineReason: null,
    }),
  };
  const service = new IncidentQuarantineService(
    new IncidentQuarantineRepository(prismaDouble(prisma)),
    audit,
    sanitizer,
    queue,
  );
  return { prisma, inTransaction, audit, queue, sanitizer, service };
}

describe('IncidentQuarantineService', () => {
  it('releases an event only after the sanitizer passed it again, with the reason on record', async () => {
    const { service, audit, queue, sanitizer, prisma, inTransaction } =
      buildQuarantine(quarantined);
    await expect(service.release('admin-1', EVENT_ID, 'checked by hand')).resolves.toEqual({
      eventId: EVENT_ID,
      trustStatus: IncidentTrustStatus.VALIDATED,
      quarantineReason: null,
    });
    expect(sanitizer.sanitize).toHaveBeenCalledWith({ message: 'held text', logTail: null });
    expect(prisma.incidentEvent.updateMany).toHaveBeenCalledWith({
      where: { eventId: EVENT_ID, trustStatus: IncidentTrustStatus.QUARANTINED },
      data: {
        sanitizedMessage: 'clean text',
        logTail: null,
        sanitizerFlags: [IncidentSanitizerFlag.ENCODED_BLOB, IncidentSanitizerFlag.URL_REMOVED],
        trustStatus: IncidentTrustStatus.VALIDATED,
        quarantineReason: null,
      },
    });
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: 'admin-1',
        action: IncidentAuditAction.QUARANTINE_RELEASED,
        target: EVENT_ID,
        before: IncidentTrustStatus.QUARANTINED,
        after: IncidentTrustStatus.VALIDATED,
        reason: 'checked by hand',
      },
      expect.anything(),
    );
    expect(await reachesMarker(audit.record.mock.calls[0]?.[1], inTransaction)).toBe(true);
    expect(queue.announceStored).toHaveBeenCalledWith([EVENT_ID]);
  });

  it('keeps an event the sanitizer still refuses, and queues nothing', async () => {
    const { service, sanitizer, queue, audit } = buildQuarantine(quarantined);
    sanitizer.sanitize.mockReturnValue({
      message: null,
      logTail: null,
      flags: [],
      trustStatus: IncidentTrustStatus.QUARANTINED,
      quarantineReason: IncidentQuarantineReason.SECRET_DETECTED,
    });
    await expect(service.release('admin-1', EVENT_ID, 'please')).resolves.toMatchObject({
      trustStatus: IncidentTrustStatus.QUARANTINED,
    });
    expect(queue.announceStored).not.toHaveBeenCalled();
    expect(audit.record.mock.calls[0]?.[0]).toMatchObject({
      after: IncidentTrustStatus.QUARANTINED,
    });
  });

  it('answers 404 when the event is missing or another operator was first', async () => {
    const missing = buildQuarantine(null).service;
    await expect(missing.release('admin-1', EVENT_ID, 'x')).rejects.toMatchObject(NOT_FOUND);
    await expect(missing.read('admin-1', EVENT_ID)).rejects.toMatchObject(NOT_FOUND);

    const raced = buildQuarantine(quarantined, 0);
    await expect(raced.service.release('admin-1', EVENT_ID, 'x')).rejects.toMatchObject(NOT_FOUND);
    expect(raced.audit.record).not.toHaveBeenCalled();
    expect(raced.queue.announceStored).not.toHaveBeenCalled();
  });

  it('records list and read, and reads quarantined rows only', async () => {
    const { service, audit, prisma } = buildQuarantine(quarantined);
    await service.list('admin-1', { limit: 25 });
    await service.read('admin-1', EVENT_ID);
    expect(audit.record.mock.calls.map((call) => call[0].action)).toEqual([
      IncidentAuditAction.QUARANTINE_LISTED,
      IncidentAuditAction.QUARANTINE_READ,
    ]);
    expect(prisma.incidentEvent.findMany.mock.calls[0]?.[0].where).toEqual({
      trustStatus: IncidentTrustStatus.QUARANTINED,
    });
    expect(prisma.incidentEvent.findFirst.mock.calls[0]?.[0].where).toEqual({
      eventId: EVENT_ID,
      trustStatus: IncidentTrustStatus.QUARANTINED,
    });
  });
});
