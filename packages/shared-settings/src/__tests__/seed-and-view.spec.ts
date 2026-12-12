import { SettingAppliesAt, SettingDanger, SettingType } from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingChangeAction, SettingSource } from '../enums/setting-state.enum';
import {
  buildSettingResetRequestSchema,
  buildSettingUpdateRequestSchema,
  settingErrorBodySchema,
  settingHistoryEntrySchema,
  settingListResponseSchema,
  settingResetRequestSchema,
  settingUpdateRequestSchema,
  settingViewSchema,
} from '../schemas/setting-contract.schemas';
import { defineRegistry } from '../utilities/define-registry.utility';
import { defineSetting } from '../utilities/define-setting.utility';
import { defaultHashOf, describeDrift, planSeed } from '../utilities/plan-seed.utility';
import { checkSettingReason } from '../utilities/setting-reason.utility';
import { hashSettingText } from '../utilities/setting-hash.utility';
import {
  canEditSetting,
  toOrphanSettingView,
  toSettingView,
} from '../utilities/setting-view.utility';
import { demoRegistry, row } from './test-fixtures';

const s = demoRegistry.settings;

describe('planSeed', () => {
  it('plans one row per definition that has none, holding the canonical default and its hash', () => {
    const plan = planSeed(demoRegistry, ['demo.maxClips', 'demo.mode']);
    expect(plan.map((entry) => entry.key)).not.toContain('demo.maxClips');
    expect(plan.map((entry) => entry.key)).not.toContain('demo.mode');
    expect(plan).toHaveLength(demoRegistry.definitions.length - 2);
    const budget = plan.find((entry) => entry.key === 'demo.budget');
    expect(budget).toEqual({
      key: 'demo.budget',
      value: '5000000',
      defaultHash: hashSettingText('5000000'),
    });
    expect(plan.find((entry) => entry.key === 'demo.enabled')?.value).toBe('false');
  });

  it('plans everything for an empty table and nothing for a full one, and is pure', () => {
    expect(planSeed(demoRegistry, [])).toHaveLength(demoRegistry.definitions.length);
    expect(planSeed(demoRegistry, new Set(demoRegistry.keys()))).toEqual([]);
    expect(planSeed(demoRegistry, [])).toEqual(planSeed(demoRegistry, []));
  });

  it('ignores existing keys of other scopes', () => {
    expect(planSeed(demoRegistry, ['other.x'])).toHaveLength(demoRegistry.definitions.length);
  });
});

describe('describeDrift', () => {
  const oldHash = hashSettingText('8');
  const movedRegistry = defineRegistry('demo', {
    maxClips: defineSetting({
      key: 'demo.maxClips',
      type: SettingType.Int,
      default: 10,
      min: 1,
      max: 50,
      unit: '',
      description: 'd',
      group: 'g',
      appliesAt: SettingAppliesAt.Live,
    }),
  });

  it('lists orphans of this scope only', () => {
    const drift = describeDrift(movedRegistry, [row('demo.gone', '1'), row('other.thing', '1')]);
    expect(drift.orphans).toEqual(['demo.gone']);
    expect(drift.defaultChanged).toEqual([]);
  });

  it('lists a row that still holds the old default after the default moved', () => {
    const stale = { ...row('demo.maxClips', '8'), defaultHash: oldHash };
    const drift = describeDrift(movedRegistry, [stale]);
    expect(drift.defaultChanged).toEqual([
      {
        key: 'demo.maxClips',
        storedValue: '8',
        oldHash,
        newHash: defaultHashOf(movedRegistry.settings.maxClips),
        newDefault: '10',
      },
    ]);
  });

  it('does not list a row an admin changed, a current row, or a legacy row without a hash', () => {
    const customised = { ...row('demo.maxClips', '20'), defaultHash: oldHash };
    expect(describeDrift(movedRegistry, [customised]).defaultChanged).toEqual([]);
    const current = { ...row('demo.maxClips', '10'), defaultHash: hashSettingText('10') };
    expect(describeDrift(movedRegistry, [current]).defaultChanged).toEqual([]);
    expect(describeDrift(movedRegistry, [row('demo.maxClips', '8')]).defaultChanged).toEqual([]);
  });
});

describe('toSettingView', () => {
  const admin = { canEdit: true, permissions: [] };

  it('shows the default at version 0 when no row exists', () => {
    const view = toSettingView(s.maxClips, null, admin);
    expect(view).toMatchObject({
      key: 'demo.maxClips',
      type: 'int',
      value: 10,
      default: 10,
      min: 1,
      max: 50,
      step: 1,
      options: null,
      unit: 'clips',
      group: 'Limits',
      version: 0,
      updatedAt: null,
      updatedBy: null,
      isDefault: true,
      source: SettingSource.Default,
      danger: SettingDanger.None,
      appliesAt: 'next_run',
      canEdit: true,
      orphan: false,
    });
    expect(view).not.toHaveProperty('modelRole');
    expect(toSettingView(s.maxClips, undefined, admin).version).toBe(0);
  });

  it('shows a stored row and whether it still equals the default', () => {
    const changed = toSettingView(s.maxClips, row('demo.maxClips', '20', 3), admin);
    expect(changed).toMatchObject({
      value: 20,
      version: 3,
      isDefault: false,
      source: 'stored',
      updatedBy: 'admin-1',
    });
    const same = toSettingView(s.maxClips, row('demo.maxClips', '10', 2), admin);
    expect(same).toMatchObject({ isDefault: true, source: 'stored' });
    const date = toSettingView(
      s.maxClips,
      { ...row('demo.maxClips', '10'), updatedAt: new Date('2026-12-05T10:00:00.000Z') },
      admin,
    );
    expect(date.updatedAt).toBe('2026-12-05T10:00:00.000Z');
  });

  it('shows the default and says so when the stored value is invalid, never the bad value', () => {
    const view = toSettingView(s.maxClips, row('demo.maxClips', '999', 7), admin);
    expect(view).toMatchObject({
      value: 10,
      source: 'invalid_stored',
      isDefault: false,
      version: 7,
    });
  });

  it('puts bigint money on the wire as decimal strings, bounds included', () => {
    const view = toSettingView(s.budget, row('demo.budget', '999999999999'), admin);
    expect(view).toMatchObject({
      value: '999999999999',
      default: '5000000',
      min: '0',
      max: '1000000000000',
      step: '1000',
    });
    expect(toSettingView(s.big, row('demo.big', '9007199254740993'), admin).value).toBe(
      '9007199254740993',
    );
    expect(() => JSON.stringify(view)).not.toThrow();
  });

  it('carries options for an enum and modelRole for a model', () => {
    expect(toSettingView(s.mode, null, admin).options).toEqual(['fast', 'careful']);
    expect(toSettingView(s.model, null, admin).modelRole).toBe('chat');
  });

  it('decides canEdit from the key permission when it names one', () => {
    expect(toSettingView(s.budget, null, { canEdit: true }).canEdit).toBe(false);
    expect(
      toSettingView(s.budget, null, { canEdit: false, permissions: ['billing.edit'] }).canEdit,
    ).toBe(true);
    expect(toSettingView(s.maxClips, null, { canEdit: false }).canEdit).toBe(false);
    expect(canEditSetting({}, { canEdit: true })).toBe(true);
    expect(canEditSetting({ editPermission: 'x' }, { canEdit: true })).toBe(false);
  });

  it('builds an orphan view that cannot be edited', () => {
    const view = toOrphanSettingView(row('demo.gone', 'whatever', 4));
    expect(view).toMatchObject({
      key: 'demo.gone',
      type: null,
      value: 'whatever',
      default: null,
      orphan: true,
      canEdit: false,
      version: 4,
    });
    expect(settingViewSchema.safeParse(view).success).toBe(true);
    expect(
      toOrphanSettingView({
        ...row('demo.gone', 'x'),
        updatedAt: new Date('2026-12-05T10:00:00.000Z'),
      }).updatedAt,
    ).toBe('2026-12-05T10:00:00.000Z');
  });

  it('produces views the wire schema accepts, for every definition', () => {
    for (const definition of demoRegistry.definitions) {
      const view = toSettingView(definition, null, admin);
      expect(settingViewSchema.safeParse(view).success).toBe(true);
      expect(settingViewSchema.safeParse({ ...view, surprise: 1 }).success).toBe(false);
    }
    const list = { scope: 'demo', items: [toSettingView(s.mode, null, admin)] };
    expect(settingListResponseSchema.safeParse(list).success).toBe(true);
    expect(settingListResponseSchema.safeParse({ scope: '', items: [] }).success).toBe(false);
  });
});

describe('request schemas and reasons', () => {
  it('needs no reason for an ordinary setting', () => {
    expect(settingUpdateRequestSchema.safeParse({ value: 5, expectedVersion: 2 }).success).toBe(
      true,
    );
    expect(
      settingUpdateRequestSchema.safeParse({ value: '5', reason: ' fix ', expectedVersion: 0 })
        .success,
    ).toBe(true);
    expect(settingUpdateRequestSchema.safeParse({ value: 5 }).success).toBe(false);
    expect(settingUpdateRequestSchema.safeParse({ value: 5, expectedVersion: -1 }).success).toBe(
      false,
    );
    expect(settingUpdateRequestSchema.safeParse({ value: 5, expectedVersion: 1.5 }).success).toBe(
      false,
    );
    expect(settingUpdateRequestSchema.safeParse({ value: null, expectedVersion: 1 }).success).toBe(
      false,
    );
    expect(
      settingUpdateRequestSchema.safeParse({ value: 5, expectedVersion: 1, extra: 1 }).success,
    ).toBe(false);
    expect(
      settingUpdateRequestSchema.safeParse({
        value: 5,
        expectedVersion: 1,
        reason: 'x'.repeat(501),
      }).success,
    ).toBe(false);
  });

  it('demands a reason of ten characters for a dangerous setting', () => {
    const schema = buildSettingUpdateRequestSchema(SettingDanger.Dangerous);
    expect(schema.safeParse({ value: 5, expectedVersion: 1 }).success).toBe(false);
    expect(schema.safeParse({ value: 5, expectedVersion: 1, reason: 'too short' }).success).toBe(
      false,
    );
    expect(schema.safeParse({ value: 5, expectedVersion: 1, reason: '   padded  ' }).success).toBe(
      false,
    );
    expect(schema.safeParse({ value: 5, expectedVersion: 1, reason: 'ten chars!!' }).success).toBe(
      true,
    );
    const reset = buildSettingResetRequestSchema(SettingDanger.Dangerous);
    expect(reset.safeParse({}).success).toBe(false);
    expect(reset.safeParse({ reason: 'back to the default' }).success).toBe(true);
    expect(settingResetRequestSchema.safeParse({}).success).toBe(true);
    expect(settingResetRequestSchema.safeParse({ expectedVersion: 3 }).success).toBe(true);
  });

  it('checks reasons without the schema', () => {
    expect(checkSettingReason(SettingDanger.None, undefined)).toEqual({ ok: true, reason: '' });
    expect(checkSettingReason(SettingDanger.Caution, '  why  ')).toEqual({
      ok: true,
      reason: 'why',
    });
    expect(checkSettingReason(SettingDanger.Dangerous, 'short')).toMatchObject({ ok: false });
    expect(checkSettingReason(SettingDanger.Dangerous, undefined)).toMatchObject({ ok: false });
    expect(checkSettingReason(SettingDanger.Dangerous, 'a long enough reason')).toMatchObject({
      ok: true,
    });
    expect(checkSettingReason(SettingDanger.None, 'x'.repeat(501))).toMatchObject({ ok: false });
  });

  it('parses history entries and error bodies', () => {
    const entry = {
      key: 'demo.maxClips',
      action: SettingChangeAction.Update,
      version: 2,
      oldValue: '10',
      newValue: '20',
      reason: '',
      actor: 'admin-1',
      createdAt: '2026-12-02T00:00:00.000Z',
    };
    expect(settingHistoryEntrySchema.safeParse(entry).success).toBe(true);
    expect(settingHistoryEntrySchema.safeParse({ ...entry, action: 'explode' }).success).toBe(
      false,
    );
    const body = {
      code: SettingErrorCode.OutOfBounds,
      message: 'no',
      min: 1,
      max: '5',
      currentVersion: 3,
    };
    expect(settingErrorBodySchema.safeParse(body).success).toBe(true);
    expect(
      settingErrorBodySchema.safeParse({ code: 'SETTING_MADE_UP', message: 'x' }).success,
    ).toBe(false);
  });
});
