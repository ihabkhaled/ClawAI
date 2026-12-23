import { INCIDENT_CARDINALITY_KEY_PREFIX } from '../../incidents/constants/incident-redis.constants';
import { IncidentCardinalityRepository } from '../repositories/incident-cardinality.repository';

const DAY = new Date('2026-12-23T00:00:00.000Z');

describe('IncidentCardinalityRepository', () => {
  it.each([
    [1, true],
    [0, false],
    ['1', null],
    [null, null],
    [2, null],
  ])('reads the reply %s as %s', async (reply, expected) => {
    const redis = { evalScript: vi.fn().mockResolvedValue(reply) };
    const repository = new IncidentCardinalityRepository(redis as never);
    await expect(repository.admit('user-a', DAY, 'group', 200)).resolves.toBe(expected);
  });

  it('keeps the account id out of the key and separates accounts and days', async () => {
    const redis = { evalScript: vi.fn().mockResolvedValue(1) };
    const repository = new IncidentCardinalityRepository(redis as never);
    await repository.admit('user-a', DAY, 'group', 200);
    await repository.admit('user-b', DAY, 'group', 200);
    await repository.admit('user-a', new Date('2026-12-24T00:00:00.000Z'), 'group', 200);

    const keys = redis.evalScript.mock.calls.map((call) => (call[1] as string[])[0] ?? '');
    expect(new Set(keys).size).toBe(3);
    for (const key of keys) {
      expect(key.startsWith(INCIDENT_CARDINALITY_KEY_PREFIX)).toBe(true);
      expect(key).not.toContain('user-');
    }
  });

  it('passes a Redis failure on', async () => {
    const redis = { evalScript: vi.fn().mockRejectedValue(new Error('down')) };
    const repository = new IncidentCardinalityRepository(redis as never);
    await expect(repository.admit('user-a', DAY, 'group', 200)).rejects.toThrow('down');
  });
});
