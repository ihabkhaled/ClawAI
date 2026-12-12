import { describe, expect, it } from 'vitest';

import {
  RegistrySettingAppliesAt,
  RegistrySettingDanger,
  RegistrySettingDraftIssue,
  RegistrySettingFailure,
  RegistrySettingInputKind,
  RegistrySettingSource,
  RegistrySettingType,
} from '@/enums/registry-setting.enum';
import type { RegistrySettingView } from '@/types/registry-settings.types';
import { registryModelPickerView } from '@/utilities/registry-settings-display.utility';
import {
  registryFailureOf,
  registryInputKind,
  groupRegistrySettings,
  isValidRegistryScope,
  parseRegistryDraft,
} from '@/utilities/registry-settings.utility';

function view(overrides: Partial<RegistrySettingView>): RegistrySettingView {
  return {
    key: 'auth.x',
    type: RegistrySettingType.Int,
    value: 10,
    default: 10,
    min: 1,
    max: 100,
    step: null,
    options: null,
    unit: '',
    description: '',
    group: 'g',
    version: 1,
    updatedAt: null,
    updatedBy: null,
    isDefault: true,
    source: RegistrySettingSource.Default,
    danger: RegistrySettingDanger.None,
    appliesAt: RegistrySettingAppliesAt.Live,
    canEdit: true,
    orphan: false,
    ...overrides,
  };
}

describe('registry settings utility', () => {
  it('picks the control from the definition', () => {
    const kind = (type: RegistrySettingType | null, options: string[] | null = null) =>
      registryInputKind(view({ type, options }));
    expect(kind(RegistrySettingType.Bool)).toBe(RegistrySettingInputKind.Switch);
    expect(kind(RegistrySettingType.Enum, ['a'])).toBe(RegistrySettingInputKind.Choice);
    expect(kind(RegistrySettingType.Enum)).toBe(RegistrySettingInputKind.Unsupported);
    expect(kind(RegistrySettingType.ModelId)).toBe(RegistrySettingInputKind.Model);
    expect(kind(RegistrySettingType.DurationS)).toBe(RegistrySettingInputKind.Number);
    expect(kind(RegistrySettingType.MicroUsd)).toBe(RegistrySettingInputKind.Number);
    expect(kind(null)).toBe(RegistrySettingInputKind.Unsupported);
  });

  it('checks a number against the bounds of the definition, whatever they are', () => {
    const narrow = view({ min: 1000, max: 2000 });
    expect(parseRegistryDraft(narrow, '1500')).toEqual({ ok: true, value: 1500 });
    expect(parseRegistryDraft(narrow, '999')).toEqual({
      ok: false,
      issue: RegistrySettingDraftIssue.BelowMin,
      bound: 1000,
    });
    expect(parseRegistryDraft(narrow, '2001')).toEqual({
      ok: false,
      issue: RegistrySettingDraftIssue.AboveMax,
      bound: 2000,
    });
    expect(parseRegistryDraft(view({ min: null, max: null }), '-5000')).toEqual({
      ok: true,
      value: -5000,
    });
  });

  it('refuses text, empty and fractions for a whole-number setting', () => {
    expect(parseRegistryDraft(view({}), '')).toMatchObject({
      issue: RegistrySettingDraftIssue.Empty,
    });
    expect(parseRegistryDraft(view({}), 'abc')).toMatchObject({
      issue: RegistrySettingDraftIssue.NotANumber,
    });
    expect(parseRegistryDraft(view({}), '2.5')).toMatchObject({
      issue: RegistrySettingDraftIssue.NotWhole,
    });
    expect(parseRegistryDraft(view({ type: RegistrySettingType.Float }), '2.5')).toEqual({
      ok: true,
      value: 2.5,
    });
  });

  it('keeps a bigint setting a decimal string and compares it exactly', () => {
    const money = view({
      type: RegistrySettingType.MicroUsd,
      min: '0',
      max: '9007199254740993',
      value: '150000',
    });
    expect(parseRegistryDraft(money, '9007199254740993')).toEqual({
      ok: true,
      value: '9007199254740993',
    });
    expect(parseRegistryDraft(money, '9007199254740994')).toMatchObject({
      issue: RegistrySettingDraftIssue.AboveMax,
    });
  });

  it('accepts only listed options and non-empty models, and reads a switch', () => {
    const choice = view({ type: RegistrySettingType.Enum, options: ['fast', 'safe'] });
    expect(parseRegistryDraft(choice, 'safe')).toEqual({ ok: true, value: 'safe' });
    expect(parseRegistryDraft(choice, 'other')).toMatchObject({
      issue: RegistrySettingDraftIssue.NotAnOption,
    });
    expect(parseRegistryDraft(view({ type: RegistrySettingType.ModelId }), '')).toMatchObject({
      issue: RegistrySettingDraftIssue.Empty,
    });
    expect(parseRegistryDraft(view({ type: RegistrySettingType.Bool }), 'false')).toEqual({
      ok: true,
      value: false,
    });
  });

  it('groups by category in the server order and validates a scope', () => {
    const groups = groupRegistrySettings([
      view({ key: 'a', group: 'One' }),
      view({ key: 'b', group: 'Two' }),
      view({ key: 'c', group: 'One' }),
    ]);
    expect(groups.map((g) => [g.name, g.items.map((i) => i.key)])).toEqual([
      ['One', ['a', 'c']],
      ['Two', ['b']],
    ]);
    expect(isValidRegistryScope('auth')).toBe(true);
    expect(isValidRegistryScope('Auth')).toBe(false);
    expect(isValidRegistryScope('../x')).toBe(false);
  });

  it('accepts a scope with a hyphen and refuses one that could escape the path', () => {
    expect(isValidRegistryScope('thread-generation')).toBe(true);
    expect(isValidRegistryScope('-thread')).toBe(false);
    expect(isValidRegistryScope('thread/generation')).toBe(false);
    expect(isValidRegistryScope('thread_generation')).toBe(false);
  });

  it('sorts a refused write by status or code', () => {
    expect(registryFailureOf({ status: 409, message: 'x' }).kind).toBe(
      RegistrySettingFailure.Conflict,
    );
    expect(registryFailureOf({ code: 'SETTING_VERSION_CONFLICT' }).kind).toBe(
      RegistrySettingFailure.Conflict,
    );
    expect(registryFailureOf({ status: 400, message: 'too big' })).toEqual({
      kind: RegistrySettingFailure.Refused,
      message: 'too big',
    });
    expect(registryFailureOf({ status: 403 }).kind).toBe(RegistrySettingFailure.NotPermitted);
    expect(registryFailureOf(new Error('x')).kind).toBe(RegistrySettingFailure.Other);
    expect(registryFailureOf(undefined).kind).toBe(RegistrySettingFailure.Other);
  });

  it('selects the picker row of a stored model id under any spelling, and keeps an unknown one visible', () => {
    const groups = [
      {
        key: 'GEMINI',
        label: 'Gemini',
        options: [{ value: 'GEMINI::gemini-2.5-pro', label: 'Gemini 2.5 Pro' }],
      },
    ];
    const labels = { group: 'Saved', tag: 'Not offered' };
    expect(registryModelPickerView(groups, 'models/gemini-2.5-pro', true, labels).value).toBe(
      'GEMINI::gemini-2.5-pro',
    );
    const missing = registryModelPickerView(groups, 'gone-model', true, labels);
    expect(missing.groups[0]?.options[0]).toMatchObject({
      label: 'gone-model',
      isLocked: true,
      lockedLabel: 'Not offered',
    });
    expect(
      registryModelPickerView(groups, 'gone-model', false, labels).groups[0]?.options[0],
    ).toMatchObject({ isLocked: false });
    expect(registryModelPickerView(groups, '', true, labels)).toEqual({ groups, value: null });
  });
});
