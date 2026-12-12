import { vi } from 'vitest';
import {
  type CachedSettingsReader,
  type SettingActor,
  SettingChangeAction,
  type StoredSettingRow,
} from '@claw/shared-settings';

import { buildOptions, TestFailure } from '../../__tests__/support/module-options.helper';
import { demoRegistry } from '../../__tests__/support/demo-registry.helper';
import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import type { TunableSettingsCaller } from '../../types/tunable-settings.types';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';
import { TunableSettingsService } from '../tunable-settings.service';

const LIMIT = 'demo.limit';
const CEILING = 'demo.ceiling';
const ADMIN: TunableSettingsCaller = { id: 'admin-1', role: 'admin' };

function build(actor: Partial<SettingActor> = {}) {
  const repository = new InMemorySettingsRepository();
  const reader: CachedSettingsReader = createSettingsReader(() => repository.list());
  const options = buildOptions();
  const metrics = new TunableSettingsMetricsSink(options);
  const audit = { recordChange: vi.fn() };
  const resolver = {
    resolve: vi.fn(async (caller: TunableSettingsCaller): Promise<SettingActor> => ({
      id: caller.id,
      canEdit: true,
      permissions: [],
      ...actor,
    })),
  };
  const service = new TunableSettingsService(
    repository as never,
    reader,
    audit as never,
    metrics,
    resolver,
    options,
  );
  return { service, repository, reader, metrics, audit, resolver };
}

const seed = (repository: InMemorySettingsRepository, key: string, value: string, version = 1) => {
  repository.rows.set(key, {
    key,
    value,
    version,
    updatedAt: new Date(0),
    updatedBy: null,
    defaultHash: null,
  } satisfies StoredSettingRow);
};

async function refusal(work: Promise<unknown>): Promise<TestFailure> {
  try {
    await work;
  } catch (error: unknown) {
    if (error instanceof TestFailure) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('TunableSettingsService', () => {
  describe('list', () => {
    it('lists every definition with its default and bounds, plus any orphan row, in this scope', async () => {
      const { service, repository, resolver } = build();
      seed(repository, LIMIT, '25', 2);
      seed(repository, 'demo.gone', '1');

      const response = await service.list(ADMIN);

      expect(response.scope).toBe('demo');
      expect(resolver.resolve).toHaveBeenCalledWith(ADMIN);
      expect(response.items.map((item) => item.key)).toEqual([
        LIMIT,
        CEILING,
        'demo.tokenWindow',
        'demo.gone',
      ]);
      expect(response.items[0]).toMatchObject({
        value: 25,
        default: 10,
        min: 1,
        max: 100,
        version: 2,
        isDefault: false,
        canEdit: true,
      });
      expect(response.items[3]).toMatchObject({ orphan: true });
    });

    it('shows a key as not editable to an actor who may not edit it', async () => {
      const { service } = build({ canEdit: false });
      const response = await service.list(ADMIN);
      expect(response.items.every((item) => !item.canEdit)).toBe(true);
    });
  });

  describe('update', () => {
    it('writes the row, its history, refreshes this replica and audits the row it wrote', async () => {
      const { service, repository, reader, metrics, audit } = build();
      seed(repository, LIMIT, '10', 1);
      await reader.refresh();

      const view = await service.update(ADMIN, LIMIT, {
        value: 25,
        reason: 'raise',
        expectedVersion: 1,
      });

      expect(view).toMatchObject({ value: 25, version: 2 });
      expect(reader.get(demoRegistry.settings.limit)).toBe(25);
      expect(repository.written).toHaveLength(1);
      expect(audit.recordChange).toHaveBeenCalledWith({
        actorUserId: 'admin-1',
        key: LIMIT,
        action: SettingChangeAction.Update,
        version: 2,
        reason: 'raise',
        oldValue: '10',
        newValue: '25',
      });
      expect(metrics.changeCounts().find((entry) => entry.key === LIMIT)?.count).toBe(1);
    });

    it('answers 409 with the current version when the page is stale, and writes and audits nothing', async () => {
      const { service, repository, audit, metrics } = build();
      seed(repository, LIMIT, '10', 3);

      const failure = await refusal(
        service.update(ADMIN, LIMIT, { value: 25, reason: 'raise', expectedVersion: 1 }),
      );

      expect(failure).toMatchObject({
        status: 409,
        code: 'SETTING_VERSION_CONFLICT',
        details: { currentVersion: 3 },
      });
      expect(repository.written).toHaveLength(0);
      expect(audit.recordChange).not.toHaveBeenCalled();
      expect(metrics.changeCounts().every((entry) => entry.count === 0)).toBe(true);
    });

    it.each([0, 101, -5])(
      'answers 400 with the bounds for %s and never clamps it into range',
      async (value) => {
        const { service, repository, audit } = build();
        seed(repository, LIMIT, '10', 1);

        const failure = await refusal(
          service.update(ADMIN, LIMIT, { value, reason: 'try', expectedVersion: 1 }),
        );

        expect(failure).toMatchObject({
          status: 400,
          code: 'SETTING_OUT_OF_BOUNDS',
          details: { min: 1, max: 100 },
        });
        expect(repository.rows.get(LIMIT)?.value).toBe('10');
        expect(audit.recordChange).not.toHaveBeenCalled();
      },
    );

    it('answers 403 to an actor who may not edit, 404 to an unknown key, 400 to a short reason on a dangerous key', async () => {
      const denied = build({ canEdit: false });
      await expect(
        refusal(denied.service.update(ADMIN, LIMIT, { value: 5, reason: 'x', expectedVersion: 0 })),
      ).resolves.toMatchObject({ status: 403, code: 'SETTING_NOT_PERMITTED' });

      const { service } = build();
      await expect(
        refusal(service.update(ADMIN, 'demo.nope', { value: 5, reason: 'x', expectedVersion: 0 })),
      ).resolves.toMatchObject({ status: 404 });
      await expect(
        refusal(service.update(ADMIN, CEILING, { value: 5, reason: 'short', expectedVersion: 0 })),
      ).resolves.toMatchObject({ status: 400, code: 'SETTING_REASON_REQUIRED' });
    });

    it('neither audits nor counts an update to the value already stored', async () => {
      const { service, repository, audit, metrics } = build();
      seed(repository, LIMIT, '10', 4);

      const view = await service.update(ADMIN, LIMIT, {
        value: 10,
        reason: 'same',
        expectedVersion: 4,
      });

      expect(view.version).toBe(4);
      expect(repository.written).toHaveLength(0);
      expect(audit.recordChange).not.toHaveBeenCalled();
      expect(metrics.changeCounts().every((entry) => entry.count === 0)).toBe(true);
    });

    it("audits the version and reason of the row THIS request wrote, not another admin's later change", async () => {
      const { service, repository, audit } = build();
      seed(repository, LIMIT, '10', 1);
      // Another admin's change lands in the history right after this request's transaction commits.
      repository.afterCommit = () => repository.appendOtherAdminChange(LIMIT, 'other admin reason');

      await service.update(ADMIN, LIMIT, { value: 25, reason: 'my reason', expectedVersion: 1 });

      expect((await repository.history(LIMIT, 1))[0]?.reason).toBe('other admin reason');
      expect(audit.recordChange).toHaveBeenCalledTimes(1);
      expect(audit.recordChange.mock.calls[0]?.[0]).toMatchObject({
        actorUserId: 'admin-1',
        version: 2,
        reason: 'my reason',
        oldValue: '10',
        newValue: '25',
      });
    });

    it('does not fail the change when the audit line cannot be built', async () => {
      const { service, repository, audit, reader } = build();
      seed(repository, LIMIT, '10', 1);
      audit.recordChange.mockImplementation(() => {
        throw new Error('broker exploded');
      });

      await expect(
        service.update(ADMIN, LIMIT, { value: 25, reason: 'raise', expectedVersion: 1 }),
      ).resolves.toMatchObject({ version: 2 });
      await reader.refresh();
      expect(reader.get(demoRegistry.settings.limit)).toBe(25);
    });

    it('logs a non-Error audit failure without throwing', async () => {
      const { service, repository, audit } = build();
      seed(repository, LIMIT, '10', 1);
      audit.recordChange.mockImplementation(() => {
        throw 'not an error object';
      });
      await expect(
        service.update(ADMIN, LIMIT, { value: 25, reason: 'raise', expectedVersion: 1 }),
      ).resolves.toMatchObject({ version: 2 });
    });
  });

  describe('reset', () => {
    it('removes the row, keeps the history, audits the reset and counts it once', async () => {
      const { service, repository, audit, metrics } = build();
      seed(repository, LIMIT, '25', 3);

      const view = await service.reset(ADMIN, LIMIT, { reason: 'back to default' });

      expect(view).toMatchObject({ value: 10, isDefault: true, version: 0 });
      expect(repository.rows.has(LIMIT)).toBe(false);
      expect(audit.recordChange).toHaveBeenCalledWith({
        actorUserId: 'admin-1',
        key: LIMIT,
        action: SettingChangeAction.Reset,
        version: 3,
        reason: 'back to default',
        oldValue: '25',
        newValue: null,
      });
      expect(metrics.changeCounts().find((entry) => entry.key === LIMIT)?.count).toBe(1);
    });

    it('does not audit or count a reset that changed nothing (the key has no row)', async () => {
      const { service, audit, metrics, repository } = build();

      const view = await service.reset(ADMIN, LIMIT, { reason: 'nothing to do' });

      expect(view).toMatchObject({ isDefault: true, version: 0 });
      expect(repository.written).toHaveLength(0);
      expect(audit.recordChange).not.toHaveBeenCalled();
      expect(metrics.changeCounts().every((entry) => entry.count === 0)).toBe(true);
    });

    it('does not audit or count a reset that lost the race to a concurrent reset', async () => {
      const { service, repository, audit, metrics } = build();
      seed(repository, LIMIT, '25', 3);
      // Another admin's reset lands just before this request's transaction reads the row.
      const run = repository.transaction.bind(repository);
      vi.spyOn(repository, 'transaction').mockImplementation((work) => {
        repository.rows.delete(LIMIT);
        return run(work);
      });

      const view = await service.reset(ADMIN, LIMIT, { reason: 'second reset' });

      expect(view).toMatchObject({ isDefault: true, version: 0 });
      expect(repository.written).toHaveLength(0);
      expect(audit.recordChange).not.toHaveBeenCalled();
      expect(metrics.changeCounts().every((entry) => entry.count === 0)).toBe(true);
    });

    it('answers 409 when the row moved on since the page read it', async () => {
      const { service, repository, audit } = build();
      seed(repository, LIMIT, '25', 5);

      const failure = await refusal(
        service.reset(ADMIN, LIMIT, { reason: 'back', expectedVersion: 2 }),
      );

      expect(failure).toMatchObject({ status: 409, details: { currentVersion: 5 } });
      expect(repository.rows.has(LIMIT)).toBe(true);
      expect(audit.recordChange).not.toHaveBeenCalled();
    });

    it("audits the reset's own row under a concurrent change by another admin", async () => {
      const { service, repository, audit } = build();
      seed(repository, LIMIT, '25', 3);
      repository.afterCommit = () => repository.appendOtherAdminChange(LIMIT, 'other admin reason');

      await service.reset(ADMIN, LIMIT, { reason: 'my reset' });

      expect(audit.recordChange.mock.calls[0]?.[0]).toMatchObject({
        action: SettingChangeAction.Reset,
        version: 3,
        reason: 'my reset',
      });
    });
  });

  describe('version never goes backwards', () => {
    it('re-creates a reset key above every version its history held', async () => {
      const { service, repository } = build();
      seed(repository, LIMIT, '10', 1);
      await service.update(ADMIN, LIMIT, { value: 20, reason: 'a', expectedVersion: 1 });
      await service.update(ADMIN, LIMIT, { value: 30, reason: 'b', expectedVersion: 2 });
      await service.reset(ADMIN, LIMIT, { reason: 'c' });

      const view = await service.update(ADMIN, LIMIT, {
        value: 40,
        reason: 'd',
        expectedVersion: 0,
      });

      expect(view.version).toBe(4);
      const stalePage = await refusal(
        service.update(ADMIN, LIMIT, { value: 50, reason: 'e', expectedVersion: 3 }),
      );
      expect(stalePage).toMatchObject({ status: 409, details: { currentVersion: 4 } });
    });
  });

  it('reads history through the repository', async () => {
    const { service, repository } = build();
    seed(repository, LIMIT, '10', 1);
    await service.update(ADMIN, LIMIT, { value: 20, reason: 'a', expectedVersion: 1 });

    await expect(service.history(LIMIT, 5)).resolves.toMatchObject([{ version: 2, reason: 'a' }]);
  });
});
