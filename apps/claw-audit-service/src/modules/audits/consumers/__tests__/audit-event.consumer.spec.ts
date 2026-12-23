import { Logger } from '@nestjs/common';
import { EventPattern } from '@claw/shared-types';

import { AuditEventConsumer } from '../audit-event.consumer';

type Row = { details: Record<string, unknown> } & Record<string, unknown>;

async function build() {
  const handlers = new Map<string, (raw: unknown) => Promise<void>>();
  const rabbit = {
    subscribe: vi.fn().mockImplementation(async (pattern: string, handler) => {
      handlers.set(pattern, handler);
    }),
  };
  const createAuditLogOnce = vi.fn(async (_id: string, _input: object): Promise<void> => {});
  await new AuditEventConsumer(rabbit as never, { createAuditLogOnce } as never).onModuleInit();
  return {
    handlers,
    createAuditLogOnce,
    deliver: async (raw: unknown): Promise<void> => {
      await handlers.get(EventPattern.AUDIT_EVENT)?.(raw);
    },
    row: (call = 0): Row => createAuditLogOnce.mock.calls[call]?.[1] as Row,
    id: (call = 0): string => createAuditLogOnce.mock.calls[call]?.[0] as string,
  };
}

// The three events of today, as their services publish them.
const delivery = {
  timestamp: '2026-12-22T10:00:00.000Z',
  userId: 'user-1',
  action: 'EXPORT',
  severity: 'MEDIUM',
  resource: 'file_delivery',
  resourceId: 'file-1',
  details: { channel: 'EMAIL', sizeBytes: 1200, origin: 'chat', outcome: 'TOO_LARGE' },
};
const job = {
  timestamp: '2026-12-22T10:00:01.000Z',
  correlationId: 'run-1',
  userId: 'user-1',
  action: 'UPDATE',
  severity: 'LOW',
  resource: 'deep_research_job',
  resourceId: 'job-1',
  details: {
    event: 'finish',
    billing: 'CREDIT',
    size: 'SMALL',
    origin: 'CHAT',
    priceMicroUsd: 500,
    status: 'DONE',
    stopReason: null,
    pagesRead: 9,
    sources: 4,
  },
};
const provider = {
  timestamp: '2026-12-22T10:00:02.000Z',
  userId: 'system',
  action: 'SETTINGS_CHANGE',
  severity: 'HIGH',
  resource: 'search_provider.credit_exhausted',
  details: { providerName: 'Main', vendor: 'vendor-a', templateSlug: 'a', rows: 2 },
};

describe('AuditEventConsumer', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([delivery, job, provider])('stores every fact of a real event %#', async (event) => {
    const { handlers, deliver, row } = await build();

    await deliver(event);

    expect([...handlers.keys()]).toEqual(['audit.event']);
    expect(row()).toEqual({
      userId: event.userId,
      action: event.action,
      entityType: event.resource,
      entityId: 'resourceId' in event ? event.resourceId : undefined,
      severity: event.severity,
      ipAddress: undefined,
      details: {
        ...event.details,
        occurredAt: event.timestamp,
        ...('correlationId' in event ? { correlationId: event.correlationId } : {}),
      },
    });
  });

  it('gives a repeated delivery the same id, and another event another one', async () => {
    const { deliver, id } = await build();

    await deliver(delivery);
    await deliver(structuredClone(delivery));
    await deliver({ ...delivery, timestamp: '2026-12-22T10:00:00.001Z' });

    expect(id(0)).toMatch(/^[0-9a-f]{24}$/u);
    expect(id(1)).toBe(id(0));
    expect(id(2)).not.toBe(id(0));
  });

  it('copies only the listed details, so an address, a name or a token never reaches the store', async () => {
    const { deliver, row } = await build();

    await deliver({
      ...delivery,
      details: {
        ...delivery.details,
        to: 'someone@example.test',
        filename: 'salary.pdf',
        accessToken: 'not-a-real-token',
        content: 'the message',
      },
      content: 'the message',
    });

    expect(Object.keys(row().details).sort()).toEqual([
      'channel',
      'occurredAt',
      'origin',
      'outcome',
      'sizeBytes',
    ]);
    expect(JSON.stringify(row())).not.toMatch(/someone|salary|not-a-real|the message/u);
  });

  it('keeps an action it does not know, and files an unknown severity as LOW', async () => {
    const { deliver, row } = await build();

    await deliver({ ...delivery, action: 'TELEPORT', severity: 'APOCALYPTIC' });

    expect(row()).toMatchObject({ action: 'TELEPORT', severity: 'LOW' });
  });

  it('cuts long values and drops nested ones', async () => {
    const { deliver, row } = await build();

    await deliver({
      ...delivery,
      resourceId: 'r'.repeat(5000),
      details: { outcome: 'x'.repeat(5000), origin: { nested: 'object' }, sizeBytes: ['a'] },
    });

    expect(row().entityId).toHaveLength(256);
    expect(row().details).toEqual({
      outcome: 'x'.repeat(256),
      occurredAt: delivery.timestamp,
    });
  });

  it.each([undefined, null, 'text', ['a']])(
    'stores an event whose details are %j',
    async (details) => {
      const { deliver, row } = await build();

      await deliver({ ...delivery, details });

      expect(row().details).toEqual({ occurredAt: delivery.timestamp });
    },
  );

  it.each([
    null,
    'text',
    {},
    { ...delivery, userId: 7 },
    { ...delivery, action: '' },
    { ...delivery, resource: undefined },
  ])('ignores a malformed event %#', async (raw) => {
    const { deliver, createAuditLogOnce } = await build();

    await deliver(raw);

    expect(createAuditLogOnce).not.toHaveBeenCalled();
  });

  it('rethrows a failed write, so the broker retries and keeps the event', async () => {
    const { deliver, createAuditLogOnce } = await build();
    createAuditLogOnce.mockRejectedValue(new Error('db down'));

    await expect(deliver(delivery)).rejects.toThrow('db down');
  });
});
