import { vi } from 'vitest';
import {
  type CachedSettingsReader,
  type SettingActor,
  SettingChangeAction,
  SettingErrorCode,
  SettingSource,
} from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';

import { BusinessException } from '../../../../common/errors';
import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { routingSettingsRegistry } from '../../settings/routing.settings';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';
import { TunableSettingsService } from '../tunable-settings.service';

const PUSH_KEY = 'routing.semanticAnalyzerTimeoutMs';
const DANGEROUS_KEY = 'routing.cbFailureThreshold';
const MANAGER: SettingActor = {
  id: 'admin-1',
  canEdit: true,
  permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
};
const VIEWER: SettingActor = {
  id: 'admin-2',
  canEdit: false,
  permissions: [Permission.ADMIN_SYSTEM_VIEW],
};
const OTHER_MANAGER: SettingActor = { ...MANAGER, id: 'admin-3' };

type Refusal = { code: string; status: number; details: Record<string, unknown> };

async function refusalOf(work: Promise<unknown>): Promise<Refusal> {
  try {
    await work;
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      const body = error.getResponse() as { details?: Record<string, unknown> };
      return { code: error.code, status: error.getStatus(), details: body.details ?? {} };
    }
    throw error;
  }
  throw new Error('expected the call to be refused');
}

function build() {
  const repository = new InMemorySettingsRepository();
  const reader: CachedSettingsReader = createSettingsReader(() => repository.list());
  const audit = { recordChange: vi.fn() };
  const metrics = new TunableSettingsMetricsSink();
  const service = new TunableSettingsService(repository as never, reader, audit as never, metrics);
  return { service, repository, reader, audit, metrics };
}

describe('TunableSettingsService', () => {
  describe('list', () => {
    it('serves every definition with server-owned bounds, default, version and source', async () => {
      const { service } = build();
      const response = await service.list(MANAGER);

      expect(response.scope).toBe('routing');
      expect(response.items.map((item) => item.key).sort()).toEqual(
        [...routingSettingsRegistry.keys()].sort(),
      );
      const breaker = response.items.find((item) => item.key === DANGEROUS_KEY);
      expect(breaker).toMatchObject({
        value: 3,
        default: 3,
        min: 1,
        max: 20,
        unit: 'failures',
        version: 0,
        source: SettingSource.Default,
        isDefault: true,
        orphan: false,
        canEdit: true,
      });
    });

    it('tells a viewer without the manage permission that nothing is editable', async () => {
      const { service } = build();
      const response = await service.list(VIEWER);
      expect(response.items.every((item) => !item.canEdit)).toBe(true);
    });

    it('shows a row with no definition as an orphan nobody can edit', async () => {
      const { service, repository } = build();
      await repository.insertDefaults([
        { key: 'routing.removedLongAgo', value: '5', defaultHash: 'x' },
      ]);
      const orphan = (await service.list(MANAGER)).items.find(
        (item) => item.key === 'routing.removedLongAgo',
      );
      expect(orphan).toMatchObject({ orphan: true, canEdit: false });
    });
  });

  describe('update', () => {
    it('stores a value inside its bounds, bumps the version, writes history and audits it', async () => {
      const { service, repository, audit } = build();

      const view = await service.update(MANAGER, PUSH_KEY, {
        value: 20_000,
        reason: 'a slow router model on the nightly batch',
        expectedVersion: 0,
      });

      expect(view).toMatchObject({ value: 20_000, version: 1, source: SettingSource.Stored });
      expect(repository.rows.get(PUSH_KEY)?.value).toBe('20000');
      expect(repository.written).toEqual([
        expect.objectContaining({
          key: PUSH_KEY,
          action: SettingChangeAction.Update,
          oldValue: null,
          newValue: '20000',
          actor: MANAGER.id,
          reason: 'a slow router model on the nightly batch',
        }),
      ]);
      expect(audit.recordChange).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: MANAGER.id,
          key: PUSH_KEY,
          action: SettingChangeAction.Update,
          newValue: '20000',
        }),
      );
    });

    it('refreshes this replica reader at once so the new value is served without waiting for the cache', async () => {
      const { service, reader } = build();
      await reader.refresh();
      expect(reader.get(routingSettingsRegistry.settings.semanticAnalyzerTimeoutMs)).toBe(12_000);

      await service.update(MANAGER, PUSH_KEY, {
        value: 40_000,
        reason: 'raise',
        expectedVersion: 0,
      });

      expect(reader.get(routingSettingsRegistry.settings.semanticAnalyzerTimeoutMs)).toBe(40_000);
    });

    it.each([
      [PUSH_KEY, 60_001],
      [PUSH_KEY, 0],
      [DANGEROUS_KEY, 21],
      [DANGEROUS_KEY, -5],
    ])(
      'refuses %s = %i with a 400 that names the bounds and stores nothing (never clamps)',
      async (key, value) => {
        const { service, repository, audit } = build();

        const refusal = await refusalOf(
          service.update(MANAGER, key, {
            value,
            reason: 'a long enough reason',
            expectedVersion: 0,
          }),
        );

        expect(refusal.code).toBe(SettingErrorCode.OutOfBounds);
        expect(refusal.status).toBe(400);
        expect(refusal.details).toHaveProperty('min');
        expect(refusal.details).toHaveProperty('max');
        expect(repository.rows.size).toBe(0);
        expect(repository.written).toHaveLength(0);
        expect(audit.recordChange).not.toHaveBeenCalled();
      },
    );

    it('refuses a value of the wrong type with a 400', async () => {
      const { service } = build();
      const refusal = await refusalOf(
        service.update(MANAGER, PUSH_KEY, { value: 'lots', reason: 'x', expectedVersion: 0 }),
      );
      expect(refusal).toMatchObject({ code: SettingErrorCode.WrongType, status: 400 });
    });

    it('refuses a stale expectedVersion with a 409 that carries the current version', async () => {
      const { service, repository, audit } = build();
      await service.update(MANAGER, PUSH_KEY, {
        value: 15_000,
        reason: 'first',
        expectedVersion: 0,
      });
      audit.recordChange.mockClear();

      const refusal = await refusalOf(
        service.update(OTHER_MANAGER, PUSH_KEY, {
          value: 30_000,
          reason: 'second',
          expectedVersion: 0,
        }),
      );

      expect(refusal.code).toBe(SettingErrorCode.VersionConflict);
      expect(refusal.status).toBe(409);
      expect(refusal.details).toMatchObject({ currentVersion: 1 });
      expect(repository.rows.get(PUSH_KEY)?.value).toBe('15000');
      expect(audit.recordChange).not.toHaveBeenCalled();
    });

    it('needs a written reason of ten characters on a dangerous key', async () => {
      const { service, repository } = build();

      const refusal = await refusalOf(
        service.update(MANAGER, DANGEROUS_KEY, {
          value: 5,
          reason: 'short',
          expectedVersion: 0,
        }),
      );

      expect(refusal).toMatchObject({ code: SettingErrorCode.ReasonRequired, status: 400 });
      expect(repository.rows.size).toBe(0);
    });

    it('refuses a viewer who holds no manage permission with a 403 and stores nothing', async () => {
      const { service, repository } = build();
      const refusal = await refusalOf(
        service.update(VIEWER, PUSH_KEY, { value: 20_000, reason: 'try it', expectedVersion: 0 }),
      );
      expect(refusal).toMatchObject({ code: SettingErrorCode.NotPermitted, status: 403 });
      expect(repository.rows.size).toBe(0);
    });

    it('answers 404 for a key no definition knows', async () => {
      const { service } = build();
      const refusal = await refusalOf(
        service.update(MANAGER, 'routing.nothingHere', {
          value: 1,
          reason: 'x',
          expectedVersion: 0,
        }),
      );
      expect(refusal).toMatchObject({ code: SettingErrorCode.UnknownKey, status: 404 });
    });

    it('does not audit or bump the version when the value did not change', async () => {
      const { service, audit } = build();
      await service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 });
      audit.recordChange.mockClear();

      const view = await service.update(MANAGER, PUSH_KEY, {
        value: 15_000,
        reason: 'same again',
        expectedVersion: 1,
      });

      expect(view.version).toBe(1);
      expect(audit.recordChange).not.toHaveBeenCalled();
    });

    it('still returns the change when the audit line cannot be sent', async () => {
      const { service, audit } = build();
      audit.recordChange.mockImplementation(() => {
        throw new Error('broker down');
      });
      await expect(
        service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 }),
      ).resolves.toMatchObject({ value: 15_000 });
    });
  });

  describe('change counter', () => {
    const countOf = (metrics: TunableSettingsMetricsSink, key: string) =>
      metrics.changeCounts().find((entry) => entry.key === key);

    it('counts an update with the danger level of the key, from the registry', async () => {
      const { service, metrics } = build();
      await service.update(MANAGER, DANGEROUS_KEY, {
        value: 5,
        reason: 'a long enough reason',
        expectedVersion: 0,
      });
      await service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 });

      expect(countOf(metrics, DANGEROUS_KEY)).toEqual({
        key: DANGEROUS_KEY,
        danger: 'dangerous',
        count: 1,
      });
      expect(countOf(metrics, PUSH_KEY)).toMatchObject({ danger: 'caution', count: 1 });
    });

    it('counts a reset of a stored key, and nothing for a refused, unchanged or empty change', async () => {
      const { service, metrics } = build();
      await service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 });
      await service.update(MANAGER, PUSH_KEY, {
        value: 15_000,
        reason: 'same',
        expectedVersion: 1,
      });
      await refusalOf(
        service.update(VIEWER, PUSH_KEY, { value: 20_000, reason: 'try it', expectedVersion: 1 }),
      );
      expect(countOf(metrics, PUSH_KEY)?.count).toBe(1);

      await service.reset(MANAGER, PUSH_KEY, { reason: 'back to normal', expectedVersion: 1 });
      expect(countOf(metrics, PUSH_KEY)?.count).toBe(2);

      await service.reset(MANAGER, PUSH_KEY, { reason: 'nothing to undo' });
      expect(countOf(metrics, PUSH_KEY)?.count).toBe(2);
    });
  });

  describe('reset', () => {
    it('removes the stored value, shows the default again and writes a reset history row', async () => {
      const { service, repository, audit } = build();
      await service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 });

      const view = await service.reset(MANAGER, PUSH_KEY, {
        reason: 'back to normal',
        expectedVersion: 1,
      });

      expect(view).toMatchObject({ value: 12_000, version: 0, source: SettingSource.Default });
      expect(repository.rows.has(PUSH_KEY)).toBe(false);
      expect(repository.written.at(-1)).toMatchObject({
        action: SettingChangeAction.Reset,
        oldValue: '15000',
        newValue: null,
        reason: 'back to normal',
      });
      expect(audit.recordChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: SettingChangeAction.Reset, oldValue: '15000' }),
      );
    });

    it('refuses a stale expectedVersion with a 409', async () => {
      const { service } = build();
      await service.update(MANAGER, PUSH_KEY, { value: 15_000, reason: 'set', expectedVersion: 0 });
      const refusal = await refusalOf(
        service.reset(MANAGER, PUSH_KEY, { reason: 'undo', expectedVersion: 7 }),
      );
      expect(refusal).toMatchObject({ code: SettingErrorCode.VersionConflict, status: 409 });
    });

    it('is a quiet no-op, not audited, when no row exists', async () => {
      const { service, audit } = build();
      const view = await service.reset(MANAGER, PUSH_KEY, { reason: 'nothing to undo' });
      expect(view.version).toBe(0);
      expect(audit.recordChange).not.toHaveBeenCalled();
    });

    it('refuses a viewer without the manage permission', async () => {
      const { service } = build();
      const refusal = await refusalOf(service.reset(VIEWER, PUSH_KEY, { reason: 'try' }));
      expect(refusal.status).toBe(403);
    });
  });

  describe('history', () => {
    it('lists the changes newest first and respects the limit', async () => {
      const { service } = build();
      await service.update(MANAGER, PUSH_KEY, { value: 11_000, reason: 'one', expectedVersion: 0 });
      await service.update(MANAGER, PUSH_KEY, { value: 12_000, reason: 'two', expectedVersion: 1 });
      await service.reset(MANAGER, PUSH_KEY, { reason: 'three' });

      const all = await service.history(PUSH_KEY, 50);
      expect(all.map((entry) => entry.reason)).toEqual(['three', 'two', 'one']);
      expect(await service.history(PUSH_KEY, 2)).toHaveLength(2);
      expect(await service.history(DANGEROUS_KEY, 50)).toEqual([]);
    });
  });
});
