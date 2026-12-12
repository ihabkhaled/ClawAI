import { type Mocked, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { CachedSettingsReader } from '@claw/shared-settings';
import { CircuitBreakerState } from '../../../common/enums';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { CircuitBreakerManager } from '../managers/circuit-breaker.manager';
import { CircuitBreakerRepository } from '../repositories/circuit-breaker.repository';
import { type CircuitBreakerRecord } from '../types/reliability.types';

// The old constant; the setting's default must equal it.
const CB_OPEN_DURATION_MS = 60_000;

function makeRecord(overrides: Partial<CircuitBreakerRecord> = {}): CircuitBreakerRecord {
  return {
    id: 'r1',
    scope: 'ANTHROPIC',
    state: CircuitBreakerState.CLOSED,
    failureCount: 0,
    openedAt: null,
    lastTransitionAt: new Date('2026-05-11T00:00:00Z'),
    createdAt: new Date('2026-05-01T00:00:00Z'),
    updatedAt: new Date('2026-05-11T00:00:00Z'),
    ...overrides,
  };
}

describe('CircuitBreakerManager', () => {
  let manager: CircuitBreakerManager;
  let repo: Mocked<CircuitBreakerRepository>;

  beforeEach(async () => {
    repo = {
      findByScope: vi.fn(),
      listAll: vi.fn(),
      upsert: vi.fn(),
    } as unknown as Mocked<CircuitBreakerRepository>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CircuitBreakerManager,
        { provide: CircuitBreakerRepository, useValue: repo },
        { provide: CachedSettingsReader, useValue: createDefaultSettingsReader() },
      ],
    }).compile();

    manager = module.get<CircuitBreakerManager>(CircuitBreakerManager);
  });

  describe('getState', () => {
    it('returns CLOSED + available when no record exists', async () => {
      repo.findByScope.mockResolvedValue(null);
      const snap = await manager.getState('ANTHROPIC');
      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
      expect(snap.isAvailable).toBe(true);
    });

    it('returns isAvailable=false when OPEN', async () => {
      repo.findByScope.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt: new Date() }),
      );
      const snap = await manager.getState('ANTHROPIC');
      expect(snap.state).toBe(CircuitBreakerState.OPEN);
      expect(snap.isAvailable).toBe(false);
    });

    it('auto-flips OPEN to HALF_OPEN after CB_OPEN_DURATION_MS', async () => {
      const openedAt = new Date('2026-05-11T00:00:00Z');
      repo.findByScope.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt }),
      );
      const later = new Date(openedAt.getTime() + CB_OPEN_DURATION_MS + 1000);
      const snap = await manager.getState('ANTHROPIC', later);
      expect(snap.state).toBe(CircuitBreakerState.HALF_OPEN);
    });
  });

  describe('recordFailure', () => {
    it('first failure creates CLOSED record with count=1', async () => {
      repo.findByScope.mockResolvedValue(null);
      repo.upsert.mockResolvedValue(makeRecord({ failureCount: 1 }));
      const snap = await manager.recordFailure('ANTHROPIC');
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.CLOSED, 1, null);
      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
    });

    it('opens after 3 consecutive failures within window', async () => {
      const now = new Date('2026-05-11T00:00:30Z');
      repo.findByScope.mockResolvedValue(
        makeRecord({ failureCount: 2, lastTransitionAt: new Date('2026-05-11T00:00:00Z') }),
      );
      repo.upsert.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt: now }),
      );
      const snap = await manager.recordFailure('ANTHROPIC', now);
      expect(snap.state).toBe(CircuitBreakerState.OPEN);
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.OPEN, 3, now);
    });

    it('failure during HALF_OPEN re-opens', async () => {
      const openedAt = new Date('2026-05-11T00:00:00Z');
      const now = new Date(openedAt.getTime() + CB_OPEN_DURATION_MS + 1000);
      repo.findByScope.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt }),
      );
      repo.upsert.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt: now }),
      );
      const snap = await manager.recordFailure('ANTHROPIC', now);
      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });

    it('resets count when failures fall outside window', async () => {
      const now = new Date('2026-05-11T00:05:00Z');
      repo.findByScope.mockResolvedValue(
        makeRecord({ failureCount: 2, lastTransitionAt: new Date('2026-05-11T00:00:00Z') }),
      );
      repo.upsert.mockResolvedValue(makeRecord({ failureCount: 1 }));
      await manager.recordFailure('ANTHROPIC', now);
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.CLOSED, 1, null);
    });
  });

  describe('recordSuccess', () => {
    it('resets failure count to 0', async () => {
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2 }));
      repo.upsert.mockResolvedValue(makeRecord({ failureCount: 0 }));
      const snap = await manager.recordSuccess('ANTHROPIC');
      expect(snap.failureCount).toBe(0);
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.CLOSED, 0, null);
    });

    it('no-ops when no record exists', async () => {
      repo.findByScope.mockResolvedValue(null);
      const snap = await manager.recordSuccess('UNKNOWN');
      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
      expect(repo.upsert).not.toHaveBeenCalled();
    });
  });

  describe('manualReset', () => {
    it('forces CLOSED + count=0', async () => {
      repo.upsert.mockResolvedValue(makeRecord({ failureCount: 0 }));
      await manager.manualReset('ANTHROPIC');
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.CLOSED, 0, null);
    });
  });

  describe('listAll', () => {
    it('returns snapshots with auto-flipped HALF_OPEN', async () => {
      const openedAt = new Date(Date.now() - CB_OPEN_DURATION_MS - 10_000);
      repo.listAll.mockResolvedValue([
        makeRecord({ scope: 'A', state: CircuitBreakerState.OPEN, openedAt }),
        makeRecord({ scope: 'B' }),
      ]);
      const snaps = await manager.listAll();
      expect(snaps[0]!.state).toBe(CircuitBreakerState.HALF_OPEN);
      expect(snaps[1]!.state).toBe(CircuitBreakerState.CLOSED);
    });
  });
});

describe('CircuitBreakerManager registry settings', () => {
  const START = new Date('2026-05-11T00:00:00Z');
  let repo: Mocked<CircuitBreakerRepository>;

  beforeEach(() => {
    repo = {
      findByScope: vi.fn(),
      listAll: vi.fn(),
      upsert: vi.fn(),
    } as unknown as Mocked<CircuitBreakerRepository>;
    repo.upsert.mockImplementation(async (scope, state, failureCount, openedAt) =>
      makeRecord({ scope, state, failureCount, openedAt }),
    );
  });

  async function managerWith(rows: Array<[string, string]> = []): Promise<CircuitBreakerManager> {
    const settings = await createLoadedSettingsReader(async () =>
      rows.map(([key, value]) => storedRow(key, value)),
    );
    return new CircuitBreakerManager(repo, settings);
  }

  describe('routing.cbFailureThreshold', () => {
    it('opens on the third failure by default, the old constant', async () => {
      const manager = await managerWith();
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 1, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', new Date(START.getTime() + 1_000));

      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
    });

    it('opens on the second failure when an admin stored 2', async () => {
      const manager = await managerWith([['routing.cbFailureThreshold', '2']]);
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 1, lastTransitionAt: START }));
      const now = new Date(START.getTime() + 1_000);

      const snap = await manager.recordFailure('ANTHROPIC', now);

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.OPEN, 2, now);
    });

    it('needs five failures when an admin stored 5', async () => {
      const manager = await managerWith([['routing.cbFailureThreshold', '5']]);
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', new Date(START.getTime() + 1_000));

      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
      expect(snap.failureCount).toBe(3);
    });
  });

  describe('routing.cbFailureWindowMs', () => {
    const later = new Date(START.getTime() + 30_000);

    it('counts a failure 30 seconds after the last by default (inside 60 seconds)', async () => {
      const manager = await managerWith();
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', later);

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });

    it('starts the count again when an admin stored a 10 second window', async () => {
      const manager = await managerWith([['routing.cbFailureWindowMs', '10000']]);
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', later);

      expect(snap.state).toBe(CircuitBreakerState.CLOSED);
      expect(repo.upsert).toHaveBeenCalledWith('ANTHROPIC', CircuitBreakerState.CLOSED, 1, null);
    });

    it('counts a failure 5 minutes later when an admin stored a 10 minute window', async () => {
      const manager = await managerWith([['routing.cbFailureWindowMs', '600000']]);
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', new Date(START.getTime() + 300_000));

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });
  });

  describe('routing.cbOpenDurationMs', () => {
    const open = makeRecord({
      state: CircuitBreakerState.OPEN,
      failureCount: 3,
      openedAt: START,
    });
    const tenSecondsLater = new Date(START.getTime() + 10_000);

    it('keeps a breaker open 10 seconds after it opened by default', async () => {
      const manager = await managerWith();
      repo.findByScope.mockResolvedValue(open);

      const snap = await manager.getState('ANTHROPIC', tenSecondsLater);

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });

    it('half-opens after the 5 seconds an admin stored', async () => {
      const manager = await managerWith([['routing.cbOpenDurationMs', '5000']]);
      repo.findByScope.mockResolvedValue(open);

      const snap = await manager.getState('ANTHROPIC', tenSecondsLater);

      expect(snap.state).toBe(CircuitBreakerState.HALF_OPEN);
    });

    it('keeps the breaker open past the old minute when an admin stored 10 minutes', async () => {
      const manager = await managerWith([['routing.cbOpenDurationMs', '600000']]);
      repo.findByScope.mockResolvedValue(open);

      const snap = await manager.getState('ANTHROPIC', new Date(START.getTime() + 120_000));

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });

    it('applies the stored duration when listing every breaker too', async () => {
      const manager = await managerWith([['routing.cbOpenDurationMs', '5000']]);
      repo.listAll.mockResolvedValue([{ ...open, openedAt: new Date(Date.now() - 10_000) }]);

      const [snap] = await manager.listAll();

      expect(snap?.state).toBe(CircuitBreakerState.HALF_OPEN);
    });
  });

  describe('when the registry cannot be read', () => {
    async function unreadable(): Promise<CircuitBreakerManager> {
      const settings = createSettingsReader(async () => {
        throw new Error('database unavailable');
      });
      await settings.refresh();
      return new CircuitBreakerManager(repo, settings);
    }

    it('opens on the third failure inside one minute, the old numbers, and never throws', async () => {
      const manager = await unreadable();
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));

      const snap = await manager.recordFailure('ANTHROPIC', new Date(START.getTime() + 59_000));

      expect(snap.state).toBe(CircuitBreakerState.OPEN);
    });

    it('starts the count again after a minute and half-opens after a minute, the old numbers', async () => {
      const manager = await unreadable();
      repo.findByScope.mockResolvedValue(makeRecord({ failureCount: 2, lastTransitionAt: START }));
      const afterReset = await manager.recordFailure(
        'ANTHROPIC',
        new Date(START.getTime() + 61_000),
      );
      expect(afterReset.state).toBe(CircuitBreakerState.CLOSED);

      repo.findByScope.mockResolvedValue(
        makeRecord({ state: CircuitBreakerState.OPEN, failureCount: 3, openedAt: START }),
      );
      const snap = await manager.getState('ANTHROPIC', new Date(START.getTime() + 60_000));
      expect(snap.state).toBe(CircuitBreakerState.HALF_OPEN);
    });
  });
});
