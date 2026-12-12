import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingType } from '../enums/setting-definition.enum';
import {
  serializeValue,
  toWireBound,
  toWireValue,
  validateValue,
} from '../utilities/setting-value.utility';
import { demoRegistry } from './test-fixtures';

const { maxClips, budget, big, ratio, timeout, enabled, mode, model } = demoRegistry.settings;

describe('validateValue: int and duration', () => {
  it('accepts a number, a digit string and a bigint inside the bounds', () => {
    expect(validateValue(maxClips, 10)).toEqual({ ok: true, value: 10 });
    expect(validateValue(maxClips, '10')).toEqual({ ok: true, value: 10 });
    expect(validateValue(maxClips, 10n)).toEqual({ ok: true, value: 10 });
    expect(validateValue(timeout, 3600)).toEqual({ ok: true, value: 3600 });
  });

  it('accepts both edges and refuses one past each', () => {
    expect(validateValue(maxClips, 1).ok).toBe(true);
    expect(validateValue(maxClips, 50).ok).toBe(true);
    const below = validateValue(maxClips, 0);
    expect(below).toMatchObject({ ok: false, code: SettingErrorCode.OutOfBounds, min: 1, max: 50 });
    expect(validateValue(maxClips, 51)).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
  });

  it('never rounds: a fraction is the wrong type, not 10', () => {
    expect(validateValue(maxClips, 10.5)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(maxClips, '10.5')).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(maxClips, Number.NaN)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
  });

  it('treats an unsafe integer or a huge digit string as out of bounds, not as a wrapped number', () => {
    expect(validateValue(maxClips, 2 ** 60)).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
    expect(validateValue(maxClips, '1180591620717411303424')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
    expect(validateValue(maxClips, '9'.repeat(5000))).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
  });

  it('refuses other kinds', () => {
    for (const raw of [null, undefined, true, {}, [], '', ' 5', '5 ', '0x10', '1e3']) {
      expect(validateValue(maxClips, raw)).toMatchObject({
        ok: false,
        code: SettingErrorCode.WrongType,
      });
    }
  });
});

describe('validateValue: bigint and micro_usd', () => {
  it('keeps every digit of a value past the safe-integer range', () => {
    const edge = validateValue(big, '9007199254740993');
    expect(edge).toEqual({ ok: true, value: 9_007_199_254_740_993n });
    expect(validateValue(big, '-9007199254740993')).toEqual({
      ok: true,
      value: -9_007_199_254_740_993n,
    });
    expect(validateValue(big, '9007199254740994')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
  });

  it('accepts micro-USD as a decimal string, a safe integer number or a bigint', () => {
    expect(validateValue(budget, '5000000')).toEqual({ ok: true, value: 5_000_000n });
    expect(validateValue(budget, 5_000_000)).toEqual({ ok: true, value: 5_000_000n });
    expect(validateValue(budget, 5_000_000n)).toEqual({ ok: true, value: 5_000_000n });
    expect(validateValue(budget, '0').ok).toBe(true);
    expect(validateValue(budget, '1000000000000').ok).toBe(true);
  });

  it('reports the bounds as decimal strings and refuses one past each', () => {
    expect(validateValue(budget, '-1')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
      min: '0',
      max: '1000000000000',
    });
    expect(validateValue(budget, '1000000000001')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
  });

  it('refuses money that a float could not hold exactly', () => {
    expect(validateValue(budget, 12.5)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(budget, '12.5')).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(budget, 2 ** 60)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(budget, 1e21)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
    expect(validateValue(budget, true)).toMatchObject({
      ok: false,
      code: SettingErrorCode.WrongType,
    });
  });
});

describe('validateValue: float, bool, enum, model_id', () => {
  it('accepts finite floats and float text and refuses the rest', () => {
    expect(validateValue(ratio, 0.25)).toEqual({ ok: true, value: 0.25 });
    expect(validateValue(ratio, '0.25')).toEqual({ ok: true, value: 0.25 });
    expect(validateValue(ratio, '1e-1')).toEqual({ ok: true, value: 0.1 });
    expect(validateValue(ratio, 1.0000001)).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
    expect(validateValue(ratio, -0.1)).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
    for (const raw of [
      Number.POSITIVE_INFINITY,
      Number.NaN,
      'abc',
      '1e999',
      '--1',
      '',
      true,
      null,
    ]) {
      expect(validateValue(ratio, raw)).toMatchObject({
        ok: false,
        code: SettingErrorCode.WrongType,
      });
    }
  });

  it('reads booleans only as true or false', () => {
    expect(validateValue(enabled, true)).toEqual({ ok: true, value: true });
    expect(validateValue(enabled, 'false')).toEqual({ ok: true, value: false });
    expect(validateValue(enabled, 'true')).toEqual({ ok: true, value: true });
    for (const raw of [1, 0, 'TRUE', 'yes', null]) {
      expect(validateValue(enabled, raw)).toMatchObject({
        ok: false,
        code: SettingErrorCode.WrongType,
      });
    }
  });

  it('accepts only listed enum values', () => {
    expect(validateValue(mode, 'careful')).toEqual({ ok: true, value: 'careful' });
    expect(validateValue(mode, 'reckless')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
      min: null,
      max: null,
    });
    expect(validateValue(mode, 3)).toMatchObject({ ok: false, code: SettingErrorCode.WrongType });
  });

  it('treats an enum spec with no options as refusing every value', () => {
    expect(validateValue({ type: SettingType.Enum }, 'a')).toMatchObject({
      ok: false,
      code: SettingErrorCode.OutOfBounds,
    });
  });

  it('accepts real model ids and refuses malformed ones', () => {
    for (const id of [
      'gemini-2.5-pro',
      'models/gemini-x',
      'us.anthropic.claude-x-v2:0',
      'org/model@v1',
      'gpt-5',
    ]) {
      expect(validateValue(model, id)).toEqual({ ok: true, value: id });
    }
    for (const raw of ['', ' gemini', 'a b', '-lead', 'x'.repeat(201), 5, null]) {
      expect(validateValue(model, raw)).toMatchObject({
        ok: false,
        code: SettingErrorCode.WrongType,
      });
    }
  });
});

describe('validateValue: a wire view is a valid spec', () => {
  it('validates with string bounds the way the editor will', () => {
    const spec = { type: SettingType.MicroUsd, min: '0', max: '100' };
    expect(validateValue(spec, '100')).toEqual({ ok: true, value: 100n });
    expect(validateValue(spec, '101')).toMatchObject({ ok: false, min: '0', max: '100' });
    expect(validateValue({ type: SettingType.Int, min: null, max: undefined }, 7)).toEqual({
      ok: true,
      value: 7,
    });
    expect(validateValue({ type: SettingType.Float }, -1e300).ok).toBe(true);
  });

  it('words the failure with the range when it has one', () => {
    const failure = validateValue(maxClips, 99);
    expect(failure.ok === false && failure.message).toBe('must be between 1 and 50');
    const open = validateValue({ type: SettingType.Int, min: 5 }, 1);
    expect(open.ok === false && open.message).toBe('must be inside the allowed range');
  });
});

describe('serialize and wire helpers', () => {
  it('writes the canonical text', () => {
    expect(serializeValue(true)).toBe('true');
    expect(serializeValue(false)).toBe('false');
    expect(serializeValue(9_007_199_254_740_993n)).toBe('9007199254740993');
    expect(serializeValue(0.5)).toBe('0.5');
    expect(serializeValue('fast')).toBe('fast');
  });

  it('puts bigint on the wire as a string and leaves the rest alone', () => {
    expect(toWireValue(5n)).toBe('5');
    expect(toWireValue(5)).toBe(5);
    expect(toWireValue(true)).toBe(true);
    expect(toWireBound(SettingType.MicroUsd, 7n)).toBe('7');
    expect(toWireBound(SettingType.MicroUsd, 7)).toBe('7');
    expect(toWireBound(SettingType.Int, 7)).toBe(7);
    expect(toWireBound(SettingType.Int, '7')).toBe(7);
    expect(toWireBound(SettingType.Int, 7n)).toBe(7);
    expect(toWireBound(SettingType.Int, null)).toBeNull();
    expect(toWireBound(SettingType.Int, undefined)).toBeNull();
  });
});
