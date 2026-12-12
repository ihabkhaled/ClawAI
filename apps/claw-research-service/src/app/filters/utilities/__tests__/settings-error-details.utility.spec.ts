import { pickSettingsErrorDetails } from '../settings-error-details.utility';

describe('pickSettingsErrorDetails', () => {
  it('keeps min, max and currentVersion', () => {
    expect(pickSettingsErrorDetails({ min: 30, max: 90, currentVersion: 3 })).toEqual({
      min: 30,
      max: 90,
      currentVersion: 3,
    });
  });

  it('keeps a null or text bound (a big-integer setting)', () => {
    expect(pickSettingsErrorDetails({ min: null, max: '9007199254740993' })).toEqual({
      min: null,
      max: '9007199254740993',
    });
  });

  it('drops every other field so an exception cannot leak a figure', () => {
    expect(pickSettingsErrorDetails({ min: 1, userId: 'u1', secretRatio: 12 })).toEqual({ min: 1 });
  });

  it('ignores a currentVersion that is not a number and a bound of another type', () => {
    expect(pickSettingsErrorDetails({ currentVersion: '4', min: { a: 1 } })).toBeUndefined();
  });

  it('returns nothing for no details, a non-object or nothing allowed', () => {
    expect(pickSettingsErrorDetails(undefined)).toBeUndefined();
    expect(pickSettingsErrorDetails(null)).toBeUndefined();
    expect(pickSettingsErrorDetails('min')).toBeUndefined();
    expect(pickSettingsErrorDetails({})).toBeUndefined();
    expect(pickSettingsErrorDetails({ other: 1 })).toBeUndefined();
  });
});
