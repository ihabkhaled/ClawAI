import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';
import { SettingsError } from '../errors/settings.error';
import { defineRegistry } from '../utilities/define-registry.utility';
import { defineSetting } from '../utilities/define-setting.utility';
import {
  isValidSettingKey,
  isValidSettingScope,
  settingKeyScope,
} from '../utilities/setting-key.utility';
import {
  describeRelation,
  findRelationViolations,
  relationHolds,
} from '../utilities/setting-relations.utility';
import { hashSettingText } from '../utilities/setting-hash.utility';
import { demoRegistry } from './test-fixtures';

const base = {
  description: 'A thing.',
  group: 'G',
  unit: 'u',
  appliesAt: SettingAppliesAt.Live,
};

function intSetting(overrides: Record<string, unknown> = {}) {
  return defineSetting({
    key: 'demo.n',
    type: SettingType.Int,
    default: 5,
    min: 1,
    max: 10,
    ...base,
    ...overrides,
  } as Parameters<typeof defineSetting<SettingType.Int>>[0]);
}

function problemOf(build: () => unknown): string {
  try {
    build();
  } catch (error) {
    expect(error).toBeInstanceOf(SettingsError);
    expect((error as SettingsError).code).toBe(SettingErrorCode.DefinitionInvalid);
    return (error as SettingsError).message;
  }
  throw new Error('expected a SettingsError');
}

describe('defineSetting', () => {
  it('fills in danger and failMode and freezes the result', () => {
    const definition = intSetting();
    expect(definition.danger).toBe(SettingDanger.None);
    expect(definition.failMode).toBe(SettingFailMode.Default);
    expect(Object.isFrozen(definition)).toBe(true);
  });

  it('keeps what the author states', () => {
    const definition = intSetting({
      danger: SettingDanger.Dangerous,
      failMode: SettingFailMode.Refuse,
      ttlSeconds: 15,
    });
    expect(definition).toMatchObject({ danger: 'dangerous', failMode: 'refuse', ttlSeconds: 15 });
  });

  it.each([
    ['a default below min', { default: 0 }, 'default is outside'],
    ['a default above max', { default: 11 }, 'default is outside'],
    ['min above max', { min: 10, max: 1, default: 5 }, 'min is above max'],
    ['a fractional bound on an int', { min: 0.5 }, 'min must be an exact number'],
    ['a bigint where a number belongs', { max: 10n }, 'max must be an exact number'],
    ['a missing max', { max: undefined }, 'max must be'],
    ['a non-positive step', { step: 0 }, 'step must be a positive'],
    ['a bad key', { key: 'noscope' }, 'key must look like'],
    ['an upper-case scope', { key: 'Demo.n' }, 'key must look like'],
    ['an empty description', { description: ' ' }, 'description is required'],
    ['an over-long description', { description: 'x'.repeat(501) }, 'description is too long'],
    ['an empty group', { group: '' }, 'group is required'],
    ['a non-text unit', { unit: 5 }, 'unit must be text'],
    ['a bad appliesAt', { appliesAt: 'later' }, 'appliesAt must be'],
    ['a bad danger', { danger: 'scary' }, 'danger must be'],
    ['a bad failMode', { failMode: 'panic' }, 'failMode must be'],
    ['a zero ttl', { ttlSeconds: 0 }, 'ttlSeconds must be'],
    ['a huge ttl', { ttlSeconds: 100_000 }, 'ttlSeconds must be'],
    ['an empty editPermission', { editPermission: '' }, 'editPermission must be'],
    ['an unknown type', { type: 'quantum' }, 'type is not a known setting type'],
  ])('rejects %s', (_label, overrides, expected) => {
    expect(problemOf(() => intSetting(overrides))).toContain(expected);
  });

  it('names every problem at once', () => {
    const message = problemOf(() => intSetting({ key: 'bad', group: '', default: 99 }));
    expect(message).toContain('key must look like');
    expect(message).toContain('group is required');
    expect(message).toContain('default is outside');
  });

  it('rejects a model_id without a modelRole or with a bad default', () => {
    const model = (overrides: Record<string, unknown>) =>
      defineSetting({
        key: 'demo.m',
        type: SettingType.ModelId,
        default: 'gemini-2.5-pro',
        modelRole: 'chat',
        ...base,
        ...overrides,
      } as Parameters<typeof defineSetting<SettingType.ModelId>>[0]);
    expect(model({}).modelRole).toBe('chat');
    expect(problemOf(() => model({ modelRole: undefined }))).toContain('modelRole is required');
    expect(problemOf(() => model({ modelRole: ' ' }))).toContain('modelRole is required');
    expect(problemOf(() => model({ default: 'not a model' }))).toContain(
      'default is not a valid model id',
    );
  });

  it('rejects a bad enum and a bad bool default', () => {
    const asEnum = (overrides: Record<string, unknown>) =>
      defineSetting({
        key: 'demo.e',
        type: SettingType.Enum,
        default: 'a',
        options: ['a', 'b'],
        ...base,
        ...overrides,
      } as Parameters<typeof defineSetting<SettingType.Enum>>[0]);
    expect(asEnum({}).options).toEqual(['a', 'b']);
    expect(problemOf(() => asEnum({ options: [] }))).toContain('options must list');
    expect(problemOf(() => asEnum({ options: undefined }))).toContain('options must list');
    expect(problemOf(() => asEnum({ options: ['a', ''] }))).toContain('options must list');
    expect(problemOf(() => asEnum({ options: ['a', 'a'] }))).toContain('must not repeat');
    expect(problemOf(() => asEnum({ default: 'c' }))).toContain(
      'default is not one of the options',
    );
    const flag = (value: unknown) =>
      defineSetting({
        key: 'demo.f',
        type: SettingType.Bool,
        default: value,
        ...base,
      } as Parameters<typeof defineSetting<SettingType.Bool>>[0]);
    expect(flag(true).default).toBe(true);
    expect(problemOf(() => flag('yes'))).toContain('default must be true or false');
  });

  it('checks bigint and float definitions in their own kind', () => {
    const money = (overrides: Record<string, unknown>) =>
      defineSetting({
        key: 'demo.p',
        type: SettingType.MicroUsd,
        default: 5n,
        min: 0n,
        max: 10n,
        ...base,
        ...overrides,
      } as Parameters<typeof defineSetting<SettingType.MicroUsd>>[0]);
    expect(money({ step: 1n }).step).toBe(1n);
    expect(problemOf(() => money({ default: 5 }))).toContain('default must be an exact bigint');
    expect(problemOf(() => money({ default: 11n }))).toContain('default is outside');
    expect(problemOf(() => money({ step: -1n }))).toContain('step must be a positive');
    const fraction = (overrides: Record<string, unknown>) =>
      defineSetting({
        key: 'demo.q',
        type: SettingType.Float,
        default: 0.5,
        min: 0,
        max: 1,
        ...base,
        ...overrides,
      } as Parameters<typeof defineSetting<SettingType.Float>>[0]);
    expect(fraction({}).default).toBe(0.5);
    expect(problemOf(() => fraction({ max: Number.POSITIVE_INFINITY }))).toContain(
      'max must be an exact number',
    );
  });

  it('reports a missing key without crashing', () => {
    expect(problemOf(() => intSetting({ key: undefined }))).toContain('<no key>');
  });
});

describe('defineRegistry', () => {
  const a = defineSetting({
    key: 'demo.a',
    type: SettingType.Int,
    default: 1,
    min: 0,
    max: 5,
    ...base,
  });
  const b = defineSetting({
    key: 'demo.b',
    type: SettingType.Int,
    default: 3,
    min: 0,
    max: 5,
    ...base,
  });
  const flag = defineSetting({ key: 'demo.flag', type: SettingType.Bool, default: true, ...base });

  it('returns a typed accessor map and lookups', () => {
    const registry = defineRegistry('demo', { a, b });
    expect(registry.scope).toBe('demo');
    expect(registry.settings.a).toBe(a);
    expect(registry.keys()).toEqual(['demo.a', 'demo.b']);
    expect(registry.has('demo.a')).toBe(true);
    expect(registry.has('demo.z')).toBe(false);
    expect(registry.get('demo.b')).toBe(b);
    expect(registry.get('demo.z')).toBeUndefined();
    expect(registry.definitions).toHaveLength(2);
    expect(demoRegistry.relations).toHaveLength(1);
  });

  it('rejects a duplicate key', () => {
    expect(problemOf(() => defineRegistry('demo', { a, again: a }))).toContain('defined twice');
  });

  it('rejects a key outside the scope and a bad scope', () => {
    expect(problemOf(() => defineRegistry('other', { a }))).toContain('outside the scope');
    expect(problemOf(() => defineRegistry('Bad Scope', { a }))).toContain('scope must be');
  });

  it('rejects a relation over a missing key, itself, or a non-numeric key', () => {
    const lte = SettingRelationOperator.LessOrEqual;
    expect(
      problemOf(() =>
        defineRegistry(
          'demo',
          { a, b },
          { relations: [{ left: 'demo.a', operator: lte, right: 'demo.z' }] },
        ),
      ),
    ).toContain('names a key that is not defined');
    expect(
      problemOf(() =>
        defineRegistry(
          'demo',
          { a, b },
          { relations: [{ left: 'demo.a', operator: lte, right: 'demo.a' }] },
        ),
      ),
    ).toContain('with itself');
    expect(
      problemOf(() =>
        defineRegistry(
          'demo',
          { a, flag },
          { relations: [{ left: 'demo.a', operator: lte, right: 'demo.flag' }] },
        ),
      ),
    ).toContain('two numeric settings');
    expect(
      problemOf(() =>
        defineRegistry(
          'demo',
          { a, b },
          { relations: [{ left: 'demo.a', operator: 'wat' as never, right: 'demo.b' }] },
        ),
      ),
    ).toContain('unknown operator');
  });

  it('rejects relations the defaults themselves break', () => {
    const message = problemOf(() =>
      defineRegistry(
        'demo',
        { a, b },
        {
          relations: [
            { left: 'demo.b', operator: SettingRelationOperator.LessOrEqual, right: 'demo.a' },
          ],
        },
      ),
    );
    expect(message).toContain('the defaults break');
    expect(message).toContain('demo.b must be <= demo.a');
  });

  it('accepts relations the defaults satisfy', () => {
    const registry = defineRegistry(
      'demo',
      { a, b },
      { relations: [{ left: 'demo.a', operator: SettingRelationOperator.Less, right: 'demo.b' }] },
    );
    expect(registry.relations).toHaveLength(1);
  });
});

describe('keys, relations and hash helpers', () => {
  it('validates keys and scopes', () => {
    expect(isValidSettingKey('demo.maxClips')).toBe(true);
    expect(isValidSettingKey('live-video.clip_min.floor')).toBe(true);
    for (const key of [
      '',
      'demo',
      'demo.',
      '.x',
      'Demo.x',
      'demo.1x',
      'demo.a.b.c.d',
      `demo.${'x'.repeat(130)}`,
      'demo.a b',
    ]) {
      expect(isValidSettingKey(key)).toBe(false);
    }
    expect(isValidSettingScope('live-video')).toBe(true);
    expect(isValidSettingScope('Live')).toBe(false);
    expect(settingKeyScope('demo.maxClips')).toBe('demo');
    expect(settingKeyScope('nodot')).toBeNull();
  });

  it('compares across number and bigint exactly', () => {
    expect(relationHolds(SettingRelationOperator.Less, 1, 2n)).toBe(true);
    expect(relationHolds(SettingRelationOperator.Less, 2, 2)).toBe(false);
    expect(relationHolds(SettingRelationOperator.LessOrEqual, 2, 2)).toBe(true);
    expect(relationHolds(SettingRelationOperator.Greater, 3n, 2)).toBe(true);
    expect(relationHolds(SettingRelationOperator.GreaterOrEqual, 2, 3)).toBe(false);
    const relation = { left: 'a', operator: SettingRelationOperator.GreaterOrEqual, right: 'b' };
    expect(describeRelation(relation)).toBe('a must be >= b');
    expect(
      findRelationViolations(
        [relation],
        new Map([
          ['a', 1],
          ['b', 2],
        ]),
      ),
    ).toEqual([relation]);
    expect(findRelationViolations([relation], new Map([['a', 1]]))).toEqual([]);
    expect(
      findRelationViolations(
        [relation],
        new Map<string, string | number>([
          ['a', 'x'],
          ['b', 2],
        ]),
      ),
    ).toEqual([]);
  });

  it('hashes stably and tells texts apart', () => {
    expect(hashSettingText('10')).toBe(hashSettingText('10'));
    expect(hashSettingText('10')).not.toBe(hashSettingText('11'));
    expect(hashSettingText('')).toBe('cbf29ce484222325');
    expect(hashSettingText('a')).toHaveLength(16);
    expect(hashSettingText('é')).not.toBe(hashSettingText('e'));
  });
});
