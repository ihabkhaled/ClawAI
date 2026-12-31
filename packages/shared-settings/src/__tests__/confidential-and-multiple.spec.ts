import { describe, expect, it } from 'vitest';

import { SettingAppliesAt, SettingType } from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingChangeAction, SettingSource } from '../enums/setting-state.enum';
import { settingHistoryEntrySchema, settingViewSchema } from '../schemas/setting-contract.schemas';
import type { SettingHistoryEntry } from '../types/setting-contract.types';
import type { StoredSettingRow } from '../types/setting-reader.types';
import { defineSetting } from '../utilities/define-setting.utility';
import { validateValue } from '../utilities/setting-value.utility';
import { isHiddenFrom, redactHistory, toSettingView } from '../utilities/setting-view.utility';

const base = {
  unit: 'basis points',
  description: 'A share.',
  group: 'Credit',
  appliesAt: SettingAppliesAt.NextRun,
} as const;

const secretShare = defineSetting({
  ...base,
  key: 'demo.share',
  type: SettingType.Int,
  default: 0,
  min: 0,
  max: 9999,
  confidential: true,
});

const wholePercent = defineSetting({
  ...base,
  key: 'demo.percent',
  type: SettingType.Int,
  default: 3000,
  min: 0,
  max: 10_000,
  step: 100,
  multipleOf: 100,
});

const stored = (value: string): StoredSettingRow => ({
  key: 'demo.share',
  value,
  version: 3,
  updatedAt: new Date(0),
  updatedBy: 'admin-1',
  defaultHash: null,
});

const entry: SettingHistoryEntry = {
  key: 'demo.share',
  action: SettingChangeAction.Update,
  version: 3,
  oldValue: '1234',
  newValue: '4321',
  reason: 'raise it to 4321',
  actor: 'admin-1',
  createdAt: '2026-12-02T00:00:00.000Z',
};

const manager = { canEdit: true };
const viewer = { canEdit: false };

describe('a confidential setting', () => {
  it('shows its value to someone who may change it', () => {
    const view = toSettingView(secretShare, stored('4321'), manager);
    expect(view).toMatchObject({ value: 4321, isDefault: false, source: SettingSource.Stored });
    expect(view).not.toHaveProperty('redacted');
  });

  it.each(['4321', '0', 'not-a-number'])(
    'shows a viewer nothing that depends on the stored text %s',
    (text) => {
      const view = toSettingView(secretShare, stored(text), viewer);
      expect(view).toMatchObject({
        value: '',
        redacted: true,
        isDefault: false,
        source: SettingSource.Stored,
        canEdit: false,
      });
      expect(JSON.stringify(view)).not.toContain('4321');
      expect(settingViewSchema.safeParse(view).success).toBe(true);
    },
  );

  it('hides it from a viewer even when no row was ever written', () => {
    expect(toSettingView(secretShare, null, viewer)).toMatchObject({
      value: '',
      redacted: true,
      isDefault: false,
    });
  });

  it('removes the values and the reason from history for a viewer only', () => {
    const [hidden] = redactHistory(secretShare, [entry], viewer);
    expect(hidden).toEqual({
      ...entry,
      oldValue: null,
      newValue: null,
      reason: '',
      redacted: true,
    });
    expect(settingHistoryEntrySchema.safeParse(hidden).success).toBe(true);
    expect(redactHistory(secretShare, [entry], manager)).toEqual([entry]);
  });

  it('leaves an ordinary key and an unknown key as they are', () => {
    expect(redactHistory(wholePercent, [entry], viewer)).toEqual([entry]);
    expect(redactHistory(undefined, [entry], viewer)).toEqual([entry]);
    expect(isHiddenFrom(wholePercent, viewer)).toBe(false);
  });

  it('follows a key permission when the definition names one', () => {
    const owned = { confidential: true, editPermission: 'billing.edit' };
    expect(isHiddenFrom(owned, { canEdit: true })).toBe(true);
    expect(isHiddenFrom(owned, { canEdit: false, permissions: ['billing.edit'] })).toBe(false);
  });

  it('is refused at definition when the flag is not a boolean', () => {
    expect(() =>
      defineSetting({
        ...base,
        key: 'demo.bad',
        type: SettingType.Bool,
        default: true,
        confidential: 'yes' as unknown as boolean,
      }),
    ).toThrow(/confidential/u);
  });
});

describe('multipleOf', () => {
  it.each([0, 100, 3000, 10_000, '5000'])('accepts %s', (value) => {
    expect(validateValue(wholePercent, value).ok).toBe(true);
  });

  it.each([1, 99, 3050, '4999'])('refuses %s without rounding it', (value) => {
    expect(validateValue(wholePercent, value)).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
      message: 'must be a multiple of 100',
    });
  });

  it('reports a value outside the range as out of range first', () => {
    expect(validateValue(wholePercent, 10_001)).toMatchObject({ ok: false, max: 10_000 });
  });

  it.each([0, -100, 1.5])('is refused at definition when it is %s', (multipleOf) => {
    expect(() =>
      defineSetting({
        ...base,
        key: 'demo.bad',
        type: SettingType.Int,
        default: 0,
        min: 0,
        max: 10,
        multipleOf,
      }),
    ).toThrow(/multipleOf/u);
  });

  it('is refused on a type that is not a whole number', () => {
    expect(() =>
      defineSetting({
        ...base,
        key: 'demo.bad',
        type: SettingType.Float,
        default: 0,
        min: 0,
        max: 10,
        multipleOf: 2,
      }),
    ).toThrow(/multipleOf/u);
  });

  it('refuses a default that is not a multiple', () => {
    expect(() =>
      defineSetting({
        ...base,
        key: 'demo.bad',
        type: SettingType.Int,
        default: 150,
        min: 0,
        max: 1000,
        multipleOf: 100,
      }),
    ).toThrow(/multiple/u);
  });
});
