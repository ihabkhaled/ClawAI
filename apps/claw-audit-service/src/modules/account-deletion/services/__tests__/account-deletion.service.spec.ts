import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { deletedUserPlaceholder } from '../../utilities/deleted-user-placeholder.utility';
import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build() {
  const repository = {
    deleteFeedbackBatch: vi.fn().mockResolvedValue(0),
    anonymiseStaffFeedbackBatch: vi.fn().mockResolvedValue(0),
    anonymiseAuditBatch: vi.fn().mockResolvedValue(0),
    anonymiseUsageBatch: vi.fn().mockResolvedValue(0),
  };
  return { repository, service: new AccountDeletionService(repository as never) };
}

describe('Audit AccountDeletionService', () => {
  it('rejects an invalid event and touches nothing', async () => {
    const { service, repository } = build();

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle(null)).rejects.toThrow('Invalid user deletion event');
    expect(repository.deleteFeedbackBatch).not.toHaveBeenCalled();
    expect(repository.anonymiseAuditBatch).not.toHaveBeenCalled();
  });

  it('works on the event user only and uses the same placeholder for every round', async () => {
    const { service, repository } = build();

    await service.handle({ ...event, round: 1 });
    await service.handle({ ...event, round: 2 });

    const placeholder = deletedUserPlaceholder('event-1');
    for (const call of repository.anonymiseAuditBatch.mock.calls) {
      expect(call).toEqual(['user-1', placeholder, ACCOUNT_DELETION_BATCH_SIZE]);
    }
    for (const call of repository.anonymiseUsageBatch.mock.calls) {
      expect(call).toEqual(['user-1', placeholder, ACCOUNT_DELETION_BATCH_SIZE]);
    }
    expect(repository.deleteFeedbackBatch).toHaveBeenCalledWith(
      'user-1',
      ACCOUNT_DELETION_BATCH_SIZE,
    );
    // The fixed prefix is itself "deleted-user-", so a random id starting with 1 would contain "user-1" by chance.
    expect(placeholder.replace(/^deleted-user-/, '')).not.toContain('user-1');
  });

  it('repeats a step until a short batch and reports the totals', async () => {
    const { service, repository } = build();
    repository.anonymiseAuditBatch
      .mockResolvedValueOnce(ACCOUNT_DELETION_BATCH_SIZE)
      .mockResolvedValueOnce(7);
    repository.deleteFeedbackBatch.mockResolvedValueOnce(2);

    await expect(service.handle(event)).resolves.toEqual({
      feedbackTicketsDeleted: 2,
      feedbackStaffEntriesAnonymised: 0,
      auditRowsAnonymised: ACCOUNT_DELETION_BATCH_SIZE + 7,
      usageRowsAnonymised: 0,
    });
    expect(repository.anonymiseAuditBatch).toHaveBeenCalledTimes(2);
  });

  it('is a no-op that succeeds when nothing is left (second run)', async () => {
    const { service } = build();

    await expect(service.handle(event)).resolves.toEqual({
      feedbackTicketsDeleted: 0,
      feedbackStaffEntriesAnonymised: 0,
      auditRowsAnonymised: 0,
      usageRowsAnonymised: 0,
    });
  });

  it('propagates a repository failure so the broker retries, then completes', async () => {
    const { service, repository } = build();
    repository.anonymiseAuditBatch.mockRejectedValueOnce(new Error('mongo down'));

    await expect(service.handle(event)).rejects.toThrow('mongo down');
    await expect(service.handle(event)).resolves.toBeDefined();
    expect(repository.deleteFeedbackBatch).toHaveBeenCalledTimes(2);
  });

  it('fails when a step never runs dry, so the broker retries', async () => {
    const { service, repository } = build();
    repository.anonymiseUsageBatch.mockResolvedValue(ACCOUNT_DELETION_BATCH_SIZE);

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch limit reached');
  });
});
