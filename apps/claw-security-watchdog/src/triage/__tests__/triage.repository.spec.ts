import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mongoTriageRepository } from '../triage.repository';

const fake = {
  findOne: vi.fn(),
  updateMany: vi.fn(async () => ({ modifiedCount: 2 })),
  findOneAndUpdate: vi.fn(async () => null),
};

vi.mock('../../shared/mongo-client', () => ({
  WATCHDOG_EVENTS_COLLECTION: 'watchdog_events',
  getDatabase: vi.fn(async () => ({ collection: () => fake })),
}));

const NOW = new Date('2026-12-10T12:00:00.000Z');

describe('mongoTriageRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads the alert kind and the pattern its last event matched', async () => {
    fake.findOne
      .mockResolvedValueOnce({ _id: 'a', kind: 'attack-signature', lastEventId: 'e' })
      .mockResolvedValueOnce({ rawEvidence: { evidence: { matches: [{ pattern: 'p1' }] } } });
    expect(await mongoTriageRepository.findAlert('a')).toEqual({
      kind: 'attack-signature',
      pattern: 'p1',
    });
  });

  it('answers unknown for an old alert with no kind or event, and null for no alert', async () => {
    fake.findOne.mockResolvedValueOnce({ _id: 'a' }).mockResolvedValueOnce(null);
    expect(await mongoTriageRepository.findAlert('a')).toEqual({ kind: 'unknown', pattern: null });
    expect(await mongoTriageRepository.findAlert('b')).toBeNull();
  });

  it('acknowledges only open alerts', async () => {
    expect(await mongoTriageRepository.acknowledgeAlerts(['a', 'b'], 'admin-1', NOW)).toBe(2);
    expect(fake.updateMany).toHaveBeenCalledWith(
      { _id: { $in: ['a', 'b'] }, acknowledged: false },
      { $set: { acknowledged: true, acknowledgedAt: NOW, acknowledgedByUserId: 'admin-1' } },
    );
  });

  it('revokes only a rule that is not revoked yet', async () => {
    expect(await mongoTriageRepository.revokeSuppression('r', 'admin-1', NOW)).toBeNull();
    expect(fake.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'r', revokedAt: null },
      { $set: { revokedAt: NOW, revokedBy: 'admin-1' } },
      { returnDocument: 'after' },
    );
  });
});
