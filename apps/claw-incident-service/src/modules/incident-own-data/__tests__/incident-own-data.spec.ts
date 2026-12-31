import type { Mock } from 'vitest';
import 'reflect-metadata';
import { IS_PUBLIC_KEY } from '@claw/shared-auth';
import { EventPattern } from '@claw/shared-types';

import { incidentEventPageSchema } from '../../incidents/dto/incident-page.dto';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentAccountDeletionConsumer } from '../consumers/incident-account-deletion.consumer';
import { IncidentOwnDataController } from '../controllers/incident-own-data.controller';
import { IncidentOwnDataRepository } from '../repositories/incident-own-data.repository';
import { IncidentOwnDataService } from '../services/incident-own-data.service';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/** True when `session` is the transaction's client: only that one reaches `marker`. */
async function reachesMarker(session: unknown, marker: Mock): Promise<boolean> {
  await (session as PrismaService).orm.public.TunableSetting.all();
  return marker.mock.calls.length === 1;
}

const id = (index: number): string => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const row = (index: number, userId: string) => ({
  eventId: id(index),
  userId,
  eventType: 'TOOL_CALL',
  observedAt: new Date('2026-12-23T09:00:00.000Z'),
  receivedAt: new Date(Date.UTC(2026, 11, 23, 10, 0, index)),
  expiresAt: new Date('2027-01-22T10:00:00.000Z'),
  extensionVersion: '1.2.3',
  toolName: null,
  errorCode: null,
  outcome: 'FAILURE',
  sanitizedMessage: 'text',
  logTail: null,
  trustStatus: 'VALIDATED',
});
type Row = ReturnType<typeof row>;
type Where = { userId?: string; eventId?: string };

/** Applies only the account filter (and the id of a lookup): a query that forgets the account leaks rows here. */
function build(rows: Row[]) {
  const state = { rows };
  const matching = ({ userId, eventId }: Where): Row[] =>
    state.rows.filter(
      (item) =>
        (userId === undefined || item.userId === userId) &&
        (eventId === undefined || item.eventId === eventId),
    );
  const nulled = { updateMany: vi.fn().mockResolvedValue({ count: 0 }) };
  const inTransaction = vi.fn().mockResolvedValue([]);
  const prisma = {
    incidentEvent: {
      findFirst: vi.fn(async ({ where }: { where: Where }) => matching(where)[0] ?? null),
      findMany: vi.fn(async ({ where, take }: { where: Where; take: number }) =>
        matching(where).slice(0, take),
      ),
      deleteMany: vi.fn(async ({ where }: { where: Where }) => {
        const gone = matching(where);
        state.rows = state.rows.filter((item) => !gone.includes(item));
        return { count: gone.length };
      }),
    },
    incidentAudit: nulled,
    incidentConfig: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    tunableSetting: nulled,
    tunableSettingHistory: nulled,
    $transaction: vi.fn(
      async (work: (transaction: unknown) => Promise<unknown>): Promise<unknown> =>
        work({ ...prisma, tunableSetting: { ...nulled, findMany: inTransaction } }),
    ),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const keys = { deleteAllForUser: vi.fn().mockResolvedValue(1), findSigningKey: vi.fn() };
  const service = new IncidentOwnDataService(
    new IncidentOwnDataRepository(prismaDouble(prisma)),
    audit,
    keys,
  );
  return { state, prisma, inTransaction, audit, keys, service };
}

const USER_A = { id: 'user-a' } as never;
const USER_B = { id: 'user-b' } as never;

describe('own incident data', () => {
  it('shows only the rows of the caller, without internal ids', async () => {
    const { service } = build([row(1, 'user-a'), row(2, 'user-b')]);
    const page = await new IncidentOwnDataController(service).list(USER_B, { limit: 25 });
    expect(page.items.map((item) => item.eventId)).toEqual([id(2)]);
    expect(page.nextCursor).toBeNull();
    for (const hidden of ['userId', 'installationId', 'keyId', 'incidentId']) {
      expect(page.items[0]).not.toHaveProperty(hidden);
    }
  });

  it('pages with the last shown id and scopes the next page to the account', async () => {
    const { service, prisma } = build([row(3, 'user-a'), row(2, 'user-a'), row(1, 'user-a')]);
    const first = await service.list('user-a', { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe(id(2));

    await service.list('user-a', { limit: 2, cursor: id(2) });
    expect(prisma.incidentEvent.findMany.mock.calls[1]?.[0].where).toMatchObject({
      userId: 'user-a',
      OR: [{ receivedAt: { lt: row(2, 'user-a').receivedAt } }, { eventId: { lt: id(2) } }],
    });
  });

  it('answers a cursor of another account exactly like a missing one', async () => {
    const { service } = build([row(1, 'user-a')]);
    const foreign = await service.list('user-b', { limit: 25, cursor: id(1) }).catch(String);
    const missing = await service.list('user-b', { limit: 25, cursor: id(9) }).catch(String);
    expect(foreign).toBe(missing);
    await expect(service.list('user-b', { limit: 25, cursor: id(1) })).rejects.toMatchObject({
      response: { code: IncidentErrorCode.NOT_FOUND },
    });
  });

  it('refuses a user id in the query and an oversized page', () => {
    expect(incidentEventPageSchema.safeParse({ userId: 'user-a' }).success).toBe(false);
    expect(incidentEventPageSchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('deletes only the rows of the caller and records it in the same transaction', async () => {
    const { service, state, audit, inTransaction } = build([row(1, 'user-a'), row(2, 'user-b')]);
    await expect(new IncidentOwnDataController(service).deleteAll(USER_B)).resolves.toEqual({
      deletedEvents: 1,
    });
    expect(state.rows.map(({ userId }) => userId)).toEqual(['user-a']);
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: 'user-b',
        action: IncidentAuditAction.OWN_DATA_DELETED,
        target: 'list',
        after: '1',
      },
      expect.anything(),
    );
    expect(await reachesMarker(audit.record.mock.calls[0]?.[1], inTransaction)).toBe(true);
    await expect(service.deleteAll('user-b')).resolves.toEqual({ deletedEvents: 0 });
  });

  it('fails the delete when it cannot be recorded', async () => {
    const { service, audit } = build([row(1, 'user-a')]);
    audit.record.mockRejectedValue(new Error('audit down'));
    await expect(new IncidentOwnDataController(service).deleteAll(USER_A)).rejects.toThrow(
      'audit down',
    );
  });

  it('is not public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, IncidentOwnDataController)).toBeUndefined();
  });
});

describe('account erasure', () => {
  const event = {
    eventId: 'e1',
    userId: 'user-a',
    deletedAt: '2026-12-23T10:00:00.000Z',
    round: 0,
  };

  it('deletes keys and events, forgets the actor and the enrolment, and may run again', async () => {
    const { service, state, keys, prisma } = build([row(1, 'user-a'), row(2, 'user-b')]);
    prisma.incidentConfig.findUnique.mockResolvedValueOnce({
      key: 'enrolled_users',
      value: 'user-b,user-a',
      version: 4,
    });
    await service.eraseAccount(event);
    await service.eraseAccount(event);

    expect(state.rows.map(({ userId }) => userId)).toEqual(['user-b']);
    expect(keys.deleteAllForUser).toHaveBeenCalledWith('user-a');
    expect(prisma.incidentAudit.updateMany).toHaveBeenCalledWith({
      where: { actorId: 'user-a' },
      data: { actorId: null },
    });
    expect(prisma.incidentConfig.updateMany).toHaveBeenCalledWith({
      where: { key: 'enrolled_users', version: 4 },
      data: { value: 'user-b', version: { increment: 1 } },
    });
  });

  it('is delivered again when the enrolment list changed meanwhile', async () => {
    const { service, prisma } = build([]);
    prisma.incidentConfig.findUnique.mockResolvedValue({
      key: 'enrolled_users',
      value: 'user-a',
      version: 1,
    });
    prisma.incidentConfig.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.eraseAccount(event)).rejects.toThrow();
  });

  it('refuses an event without a user id and deletes nothing', async () => {
    const { service, state } = build([row(1, 'user-a')]);
    await expect(service.eraseAccount({ eventId: 'e1' })).rejects.toThrow();
    expect(state.rows).toHaveLength(1);
  });

  it('subscribes to USER_DELETED and rethrows a fixed text', async () => {
    const rabbit = { subscribe: vi.fn() };
    const ownData = { eraseAccount: vi.fn().mockRejectedValue(new Error('private text')) };
    await new IncidentAccountDeletionConsumer(rabbit as never, ownData as never).onModuleInit();
    expect(rabbit.subscribe).toHaveBeenCalledWith(EventPattern.USER_DELETED, expect.any(Function));
    const callback = rabbit.subscribe.mock.calls[0]?.[1] as (message: unknown) => Promise<void>;
    await expect(callback(event)).rejects.toThrow(/^Incident account deletion failed$/u);
  });
});
