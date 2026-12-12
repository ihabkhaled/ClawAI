import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingChangeAction, SettingSource } from '../enums/setting-state.enum';
import { applySettingUpdate, resetSetting } from '../store/apply-setting-update.utility';
import { defaultHashOf } from '../utilities/plan-seed.utility';
import { demoRegistry, memoryStore, row } from './test-fixtures';

const s = demoRegistry.settings;
const admin = { id: 'admin-9', canEdit: true, permissions: ['billing.edit'] };

describe('applySettingUpdate', () => {
  it('inserts a first value at version 1 with its history row, in one transaction', async () => {
    const store = memoryStore();
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 20, expectedVersion: 0, reason: ' busy week ' },
      admin,
    );
    expect(result).toMatchObject({
      ok: true,
      view: { value: 20, version: 1, updatedBy: 'admin-9', source: SettingSource.Stored },
    });
    expect(store.rows.get('demo.maxClips')).toMatchObject({
      value: '20',
      version: 1,
      defaultHash: defaultHashOf(s.maxClips),
    });
    expect(store.history_).toEqual([
      {
        key: 'demo.maxClips',
        action: SettingChangeAction.Update,
        version: 1,
        oldValue: null,
        newValue: '20',
        reason: 'busy week',
        actor: 'admin-9',
      },
    ]);
    expect(store.transactions).toBe(1);
  });

  it('updates with the version it read, bumps it and records old and new', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 4)]);
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: '30', expectedVersion: 4 },
      admin,
    );
    expect(result).toMatchObject({ ok: true, view: { value: 30, version: 5 } });
    expect(store.history_[0]).toMatchObject({
      oldValue: '20',
      newValue: '30',
      version: 5,
      reason: '',
    });
  });

  it('answers 409 SETTING_VERSION_CONFLICT with the current version and writes nothing', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 4)]);
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 30, expectedVersion: 3 },
      admin,
    );
    expect(result).toEqual({
      ok: false,
      status: 409,
      error: {
        code: SettingErrorCode.VersionConflict,
        message: 'demo.maxClips changed since you read it',
        currentVersion: 4,
      },
    });
    expect(store.rows.get('demo.maxClips')?.value).toBe('20');
    expect(store.history_).toEqual([]);
  });

  it('conflicts when the row was never written but the caller expected one', async () => {
    const store = memoryStore();
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 30, expectedVersion: 2 },
      admin,
    );
    expect(result).toMatchObject({ ok: false, status: 409, error: { currentVersion: 0 } });
  });

  it('conflicts when the compare-and-set loses a race after the check', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 1)]);
    const realTransaction = store.transaction.bind(store);
    store.transaction = (work) =>
      realTransaction((tx) =>
        work({
          ...tx,
          upsertWithVersion: async () => {
            store.rows.set('demo.maxClips', row('demo.maxClips', '99', 2));
            return null;
          },
        }),
      );
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 30, expectedVersion: 1 },
      admin,
    );
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      error: { code: SettingErrorCode.VersionConflict, currentVersion: 2 },
    });
    expect(store.history_).toEqual([]);
  });

  it('writes nothing and bumps nothing for a no-op change', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 4)]);
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 20, expectedVersion: 4 },
      admin,
    );
    expect(result).toMatchObject({ ok: true, view: { value: 20, version: 4 } });
    expect(store.history_).toEqual([]);
  });

  it('refuses out-of-bounds and wrong-type values with the bounds, and never clamps', async () => {
    const store = memoryStore();
    const high = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 51, expectedVersion: 0 },
      admin,
    );
    expect(high).toMatchObject({
      ok: false,
      status: 400,
      error: { code: SettingErrorCode.OutOfBounds, min: 1, max: 50 },
    });
    const wrong = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 'ten', expectedVersion: 0 },
      admin,
    );
    expect(wrong).toMatchObject({
      ok: false,
      status: 400,
      error: { code: SettingErrorCode.WrongType },
    });
    const money = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.budget', value: '-1', expectedVersion: 0, reason: 'a proper reason' },
      admin,
    );
    expect(money).toMatchObject({
      ok: false,
      error: { code: SettingErrorCode.OutOfBounds, min: '0', max: '1000000000000' },
    });
    expect(store.rows.size).toBe(0);
    expect(store.transactions).toBe(0);
  });

  it('refuses an unknown key (404) and a caller without the permission (403)', async () => {
    const store = memoryStore();
    expect(
      await applySettingUpdate(
        store,
        demoRegistry,
        { key: 'demo.nope', value: 1, expectedVersion: 0 },
        admin,
      ),
    ).toMatchObject({
      ok: false,
      status: 404,
      error: { code: SettingErrorCode.UnknownKey },
    });
    const noRight = { id: 'u', canEdit: true };
    expect(
      await applySettingUpdate(
        store,
        demoRegistry,
        { key: 'demo.budget', value: '1', expectedVersion: 0, reason: 'a proper reason' },
        noRight,
      ),
    ).toMatchObject({ ok: false, status: 403, error: { code: SettingErrorCode.NotPermitted } });
    expect(
      await applySettingUpdate(
        store,
        demoRegistry,
        { key: 'demo.maxClips', value: 5, expectedVersion: 0 },
        { id: 'u', canEdit: false },
      ),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it('demands a reason for a dangerous setting', async () => {
    const store = memoryStore();
    const missing = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.budget', value: '1000', expectedVersion: 0 },
      admin,
    );
    expect(missing).toMatchObject({
      ok: false,
      status: 400,
      error: { code: SettingErrorCode.ReasonRequired },
    });
    const ok = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.budget', value: '1000', expectedVersion: 0, reason: 'cut spend for audit' },
      admin,
    );
    expect(ok).toMatchObject({ ok: true, view: { value: '1000', version: 1 } });
  });

  it('refuses a change that breaks a relation with the stored partner, and allows one that keeps it', async () => {
    const store = memoryStore([row('demo.maxClipMs', '30000', 2)]);
    const broken = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.minClipMs', value: 40_000, expectedVersion: 0 },
      admin,
    );
    expect(broken).toEqual({
      ok: false,
      status: 400,
      error: {
        code: SettingErrorCode.RelationViolated,
        message: 'demo.minClipMs must be <= demo.maxClipMs',
      },
    });
    const lowerMax = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClipMs', value: 3000, expectedVersion: 2 },
      admin,
    );
    expect(lowerMax).toMatchObject({
      ok: false,
      error: { code: SettingErrorCode.RelationViolated },
    });
    const fine = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.minClipMs', value: 20_000, expectedVersion: 0 },
      admin,
    );
    expect(fine.ok).toBe(true);
  });

  it('treats an invalid stored partner as its default when checking a relation', async () => {
    const store = memoryStore([row('demo.maxClipMs', 'garbage', 2)]);
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.minClipMs', value: 59_000, expectedVersion: 0 },
      admin,
    );
    expect(result.ok).toBe(true);
    const tooHigh = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.minClipMs', value: 61_000, expectedVersion: 1 },
      admin,
    );
    expect(tooHigh).toMatchObject({
      ok: false,
      error: { code: SettingErrorCode.RelationViolated },
    });
  });

  it('keeps bigint money exact end to end', async () => {
    const store = memoryStore();
    const result = await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.big', value: '9007199254740993', expectedVersion: 0 },
      admin,
    );
    expect(result).toMatchObject({ ok: true, view: { value: '9007199254740993' } });
    expect(store.rows.get('demo.big')?.value).toBe('9007199254740993');
  });
});

describe('resetSetting', () => {
  it('removes the row, records the old value and returns the default view', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 4)]);
    const result = await resetSetting(
      store,
      demoRegistry,
      { key: 'demo.maxClips', reason: 'back', expectedVersion: 4 },
      admin,
    );
    expect(result).toMatchObject({
      ok: true,
      view: { value: 10, version: 0, source: SettingSource.Default, isDefault: true },
    });
    expect(store.rows.has('demo.maxClips')).toBe(false);
    expect(store.history_).toEqual([
      {
        key: 'demo.maxClips',
        action: SettingChangeAction.Reset,
        version: 4,
        oldValue: '20',
        newValue: null,
        reason: 'back',
        actor: 'admin-9',
      },
    ]);
  });

  it('is a no-op when there is no row, and ignores a missing expectedVersion', async () => {
    const store = memoryStore();
    const result = await resetSetting(store, demoRegistry, { key: 'demo.maxClips' }, admin);
    expect(result).toMatchObject({ ok: true, view: { version: 0 } });
    expect(store.history_).toEqual([]);
  });

  it('conflicts on a stale version and when the delete loses a race', async () => {
    const store = memoryStore([row('demo.maxClips', '20', 4)]);
    expect(
      await resetSetting(store, demoRegistry, { key: 'demo.maxClips', expectedVersion: 3 }, admin),
    ).toMatchObject({
      ok: false,
      status: 409,
      error: { currentVersion: 4 },
    });
    const realTransaction = store.transaction.bind(store);
    store.transaction = (work) =>
      realTransaction((tx) => work({ ...tx, delete: async () => false }));
    expect(
      await resetSetting(store, demoRegistry, { key: 'demo.maxClips', expectedVersion: 4 }, admin),
    ).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('refuses a reset that would break a relation', async () => {
    const store = memoryStore([
      row('demo.minClipMs', '30000', 1),
      row('demo.maxClipMs', '40000', 1),
    ]);
    const result = await resetSetting(
      store,
      demoRegistry,
      { key: 'demo.minClipMs', expectedVersion: 1 },
      admin,
    );
    expect(result.ok).toBe(true);
    const store2 = memoryStore([
      row('demo.minClipMs', '3000', 1),
      row('demo.maxClipMs', '4000', 1),
    ]);
    const broken = await resetSetting(
      store2,
      demoRegistry,
      { key: 'demo.minClipMs', expectedVersion: 1 },
      admin,
    );
    expect(broken).toMatchObject({ ok: false, error: { code: SettingErrorCode.RelationViolated } });
  });

  it('applies the same unknown-key, permission and reason checks', async () => {
    const store = memoryStore([row('demo.budget', '5', 1)]);
    expect(await resetSetting(store, demoRegistry, { key: 'demo.nope' }, admin)).toMatchObject({
      status: 404,
    });
    expect(
      await resetSetting(store, demoRegistry, { key: 'demo.budget' }, { id: 'u', canEdit: true }),
    ).toMatchObject({ status: 403 });
    expect(await resetSetting(store, demoRegistry, { key: 'demo.budget' }, admin)).toMatchObject({
      status: 400,
      error: { code: SettingErrorCode.ReasonRequired },
    });
    expect(
      await resetSetting(
        store,
        demoRegistry,
        { key: 'demo.budget', reason: 'restoring the default' },
        admin,
      ),
    ).toMatchObject({ ok: true });
  });

  it('exposes history through the store', async () => {
    const store = memoryStore();
    await applySettingUpdate(
      store,
      demoRegistry,
      { key: 'demo.maxClips', value: 20, expectedVersion: 0 },
      admin,
    );
    const history = await store.history('demo.maxClips', 10);
    expect(history).toHaveLength(1);
    expect(history[0]?.createdAt).toBe('2026-12-02T00:00:00.000Z');
  });
});
