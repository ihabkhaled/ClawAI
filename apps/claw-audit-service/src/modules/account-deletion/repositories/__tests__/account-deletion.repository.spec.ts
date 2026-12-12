import { AccountDeletionRepository } from '../account-deletion.repository';

function lean(rows: unknown[]) {
  const query = {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(rows),
  };
  return query;
}

function build(options: { tickets?: unknown[]; audit?: unknown[]; usage?: unknown[] }) {
  const ticketQuery = lean(options.tickets ?? []);
  const auditQuery = lean(options.audit ?? []);
  const usageQuery = lean(options.usage ?? []);
  const ticketModel = {
    find: vi.fn().mockReturnValue(ticketQuery),
    deleteMany: vi.fn().mockResolvedValue({ deletedCount: (options.tickets ?? []).length }),
    updateMany: vi.fn().mockResolvedValue({}),
  };
  const auditLogModel = { find: vi.fn().mockReturnValue(auditQuery), bulkWrite: vi.fn() };
  const usageLedgerModel = { find: vi.fn().mockReturnValue(usageQuery), updateMany: vi.fn() };
  return {
    ticketModel,
    auditLogModel,
    usageLedgerModel,
    repository: new AccountDeletionRepository(
      auditLogModel as never,
      usageLedgerModel as never,
      ticketModel as never,
    ),
  };
}

describe('Audit AccountDeletionRepository', () => {
  describe('deleteFeedbackBatch', () => {
    it('selects and deletes only the event user tickets', async () => {
      const { ticketModel, repository } = build({ tickets: [{ _id: 't1' }, { _id: 't2' }] });

      await expect(repository.deleteFeedbackBatch('user-1', 500)).resolves.toBe(2);

      expect(ticketModel.find).toHaveBeenCalledWith({ userId: 'user-1' });
      expect(ticketModel.deleteMany).toHaveBeenCalledWith({
        _id: { $in: ['t1', 't2'] },
        userId: 'user-1',
      });
    });

    it('does nothing when no ticket is left (second run)', async () => {
      const { ticketModel, repository } = build({});

      await expect(repository.deleteFeedbackBatch('user-1', 500)).resolves.toBe(0);
      expect(ticketModel.deleteMany).not.toHaveBeenCalled();
    });

    it('propagates a database failure', async () => {
      const { ticketModel, repository } = build({ tickets: [{ _id: 't1' }] });
      ticketModel.deleteMany.mockRejectedValue(new Error('mongo down'));

      await expect(repository.deleteFeedbackBatch('user-1', 500)).rejects.toThrow('mongo down');
    });
  });

  describe('anonymiseStaffFeedbackBatch', () => {
    it('replaces the staff id on history entries and the last actor of the matched tickets', async () => {
      const { ticketModel, repository } = build({ tickets: [{ _id: 't1' }] });

      await expect(
        repository.anonymiseStaffFeedbackBatch('user-1', 'deleted-user-x', 500),
      ).resolves.toBe(1);

      expect(ticketModel.find).toHaveBeenCalledWith({
        $or: [{ 'history.actorId': 'user-1' }, { lastActorId: 'user-1' }],
      });
      expect(ticketModel.updateMany).toHaveBeenNthCalledWith(
        1,
        { _id: { $in: ['t1'] }, 'history.actorId': 'user-1' },
        {
          $set: { 'history.$[entry].actorId': 'deleted-user-x', 'history.$[entry].actorEmail': '' },
        },
        { arrayFilters: [{ 'entry.actorId': 'user-1' }] },
      );
      expect(ticketModel.updateMany).toHaveBeenNthCalledWith(
        2,
        { _id: { $in: ['t1'] }, lastActorId: 'user-1' },
        { $set: { lastActorId: 'deleted-user-x' } },
      );
    });

    it('does nothing when no ticket names the user (second run)', async () => {
      const { ticketModel, repository } = build({});

      await expect(repository.anonymiseStaffFeedbackBatch('user-1', 'p', 500)).resolves.toBe(0);
      expect(ticketModel.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('anonymiseAuditBatch', () => {
    it('looks for rows that name the event user as actor, entity or referenced account', async () => {
      const { auditLogModel, repository } = build({});

      await repository.anonymiseAuditBatch('user-1', 'p', 500);

      const filter = auditLogModel.find.mock.calls[0]?.[0] as {
        $or: Array<Record<string, string>>;
      };
      expect(filter.$or).toContainEqual({ userId: 'user-1' });
      expect(filter.$or).toContainEqual({ entityId: 'user-1' });
      expect(filter.$or).toContainEqual({ 'details.targetUserId': 'user-1' });
      for (const clause of filter.$or) {
        expect(Object.values(clause)).toEqual(['user-1']);
      }
    });

    it('writes the scrub per row and keeps action, severity and time untouched', async () => {
      const { auditLogModel, repository } = build({
        audit: [
          {
            _id: 'a1',
            userId: 'user-1',
            ipAddress: '203.0.113.9',
            details: { email: 'person@example.com', provider: 'GEMINI' },
          },
          { _id: 'a2', userId: 'admin-9', entityId: 'user-1', details: { targetUserId: 'user-1' } },
        ],
      });

      await expect(repository.anonymiseAuditBatch('user-1', 'deleted-user-x', 500)).resolves.toBe(
        2,
      );

      const operations = auditLogModel.bulkWrite.mock.calls[0]?.[0] as Array<{
        updateOne: { filter: unknown; update: Record<string, Record<string, unknown>> };
      }>;
      expect(operations).toHaveLength(2);
      expect(operations[0]?.updateOne.filter).toEqual({ _id: 'a1' });
      expect(operations[0]?.updateOne.update).toEqual({
        $set: { userId: 'deleted-user-x', details: { provider: 'GEMINI' } },
        $unset: { ipAddress: '' },
      });
      expect(operations[1]?.updateOne.update).toEqual({
        $set: { entityId: 'deleted-user-x', details: { targetUserId: 'deleted-user-x' } },
      });
      for (const operation of operations) {
        expect(Object.keys(operation.updateOne.update['$set'] ?? {})).not.toEqual(
          expect.arrayContaining(['action', 'severity', 'createdAt']),
        );
      }
    });

    it('does nothing when no row mentions the user (second run)', async () => {
      const { auditLogModel, repository } = build({});

      await expect(repository.anonymiseAuditBatch('user-1', 'p', 500)).resolves.toBe(0);
      expect(auditLogModel.bulkWrite).not.toHaveBeenCalled();
    });

    it('propagates a database failure', async () => {
      const { auditLogModel, repository } = build({
        audit: [{ _id: 'a1', userId: 'user-1', details: {} }],
      });
      auditLogModel.bulkWrite.mockRejectedValue(new Error('mongo down'));

      await expect(repository.anonymiseAuditBatch('user-1', 'p', 500)).rejects.toThrow(
        'mongo down',
      );
    });
  });

  describe('anonymiseUsageBatch', () => {
    it('replaces the user id of the event user rows and drops the thread and message pointers', async () => {
      const { usageLedgerModel, repository } = build({ usage: [{ _id: 'u1' }, { _id: 'u2' }] });

      await expect(repository.anonymiseUsageBatch('user-1', 'deleted-user-x', 500)).resolves.toBe(
        2,
      );

      expect(usageLedgerModel.find).toHaveBeenCalledWith({ userId: 'user-1' });
      expect(usageLedgerModel.updateMany).toHaveBeenCalledWith(
        { _id: { $in: ['u1', 'u2'] }, userId: 'user-1' },
        {
          $set: { userId: 'deleted-user-x' },
          $unset: { 'metadata.messageId': '', 'metadata.threadId': '' },
        },
      );
    });

    it('does nothing when no row is left (second run)', async () => {
      const { usageLedgerModel, repository } = build({});

      await expect(repository.anonymiseUsageBatch('user-1', 'p', 500)).resolves.toBe(0);
      expect(usageLedgerModel.updateMany).not.toHaveBeenCalled();
    });
  });
});
