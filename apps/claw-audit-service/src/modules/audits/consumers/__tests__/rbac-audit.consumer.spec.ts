import {
  RBAC_AUDIT_ACTIONS,
  RBAC_ROLE_ASSIGNED_EVENT,
  RBAC_ROLE_PERMISSIONS_CHANGED_EVENT,
} from '../../constants/rbac-audit.constants';
import { RbacAuditConsumer } from '../rbac-audit.consumer';

function build() {
  const handlers = new Map<string, (raw: unknown) => Promise<void>>();
  const rabbit = {
    subscribe: vi.fn().mockImplementation(async (pattern: string, handler) => {
      handlers.set(pattern, handler);
    }),
  };
  const audits = { createAuditLog: vi.fn().mockResolvedValue(undefined) };
  const consumer = new RbacAuditConsumer(rabbit as never, audits as never);
  return { consumer, handlers, audits };
}

const assigned = {
  actorUserId: 'super-1',
  targetUserId: 'user-2',
  change: 'USER_ROLE_CHANGED',
  before: { role: 'ADMIN', roleId: 'r-admin', roleSlug: 'ADMIN' },
  after: { role: 'USER', roleId: 'r-user', roleSlug: 'USER' },
  at: '2026-11-30T10:00:00Z',
};

describe('RbacAuditConsumer', () => {
  it('subscribes to role assignment and role permission events', async () => {
    const { consumer, handlers } = build();
    await consumer.onModuleInit();
    expect([...handlers.keys()].sort()).toEqual(
      [RBAC_ROLE_ASSIGNED_EVENT, RBAC_ROLE_PERMISSIONS_CHANGED_EVENT].sort(),
    );
  });

  it('writes the assignment with actor, target, before and after, copying nothing extra', async () => {
    const { consumer, handlers, audits } = build();
    await consumer.onModuleInit();

    await handlers.get(RBAC_ROLE_ASSIGNED_EVENT)?.({ ...assigned, email: 'leak@example.com' });

    expect(audits.createAuditLog).toHaveBeenCalledExactlyOnceWith({
      userId: 'super-1',
      action: RBAC_AUDIT_ACTIONS.ROLE_ASSIGNED,
      entityType: 'user',
      entityId: 'user-2',
      severity: 'HIGH',
      details: {
        change: 'USER_ROLE_CHANGED',
        before: assigned.before,
        after: assigned.after,
        at: assigned.at,
      },
    });
  });

  it('writes a permission change against the role', async () => {
    const { consumer, handlers, audits } = build();
    await consumer.onModuleInit();

    await handlers.get(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT)?.({
      actorUserId: 'super-1',
      roleId: 'r-user',
      roleSlug: 'USER',
      before: ['CHAT_USE'],
      after: [],
      added: [],
      removed: ['CHAT_USE'],
      affectedUserCount: 4,
    });

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RBAC_AUDIT_ACTIONS.PERMISSIONS_CHANGED,
        entityType: 'role',
        entityId: 'r-user',
        details: expect.objectContaining({ removed: ['CHAT_USE'], affectedUserCount: 4 }),
      }),
    );
  });

  it.each([null, 'text', {}, { actorUserId: 'a' }, { targetUserId: 'b' }])(
    'ignores a malformed event %j',
    async (raw) => {
      const { consumer, handlers, audits } = build();
      await consumer.onModuleInit();

      await handlers.get(RBAC_ROLE_ASSIGNED_EVENT)?.(raw);

      expect(audits.createAuditLog).not.toHaveBeenCalled();
    },
  );

  it('rethrows a failed write, so the broker retries and keeps the event', async () => {
    const { consumer, handlers, audits } = build();
    await consumer.onModuleInit();
    audits.createAuditLog.mockRejectedValue(new Error('db down'));

    await expect(handlers.get(RBAC_ROLE_ASSIGNED_EVENT)?.(assigned)).rejects.toThrow('db down');
  });
});
