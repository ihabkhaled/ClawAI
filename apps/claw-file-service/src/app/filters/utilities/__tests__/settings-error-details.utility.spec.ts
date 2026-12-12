import { pickSettingsErrorDetails } from '../settings-error-details.utility';

describe('pickSettingsErrorDetails', () => {
  it('keeps the bounds and the current version of a refused setting write', () => {
    expect(
      pickSettingsErrorDetails({ min: 1, max: '9007199254740993', currentVersion: 4 }),
    ).toEqual({ min: 1, max: '9007199254740993', currentVersion: 4 });
  });

  it('keeps a null bound, which is how an open end travels', () => {
    expect(pickSettingsErrorDetails({ min: null })).toEqual({ min: null });
  });

  it('drops every field that is not one of the three, so nothing internal reaches the wire', () => {
    expect(pickSettingsErrorDetails({ min: 1, secretRatio: 12, userId: 'u1' })).toEqual({ min: 1 });
  });

  it('returns nothing when there is nothing to carry', () => {
    expect(pickSettingsErrorDetails(undefined)).toBeUndefined();
    expect(pickSettingsErrorDetails(null)).toBeUndefined();
    expect(pickSettingsErrorDetails('text')).toBeUndefined();
    expect(pickSettingsErrorDetails({ userId: 'u1' })).toBeUndefined();
    expect(pickSettingsErrorDetails({ min: { nested: 1 }, currentVersion: '2' })).toBeUndefined();
  });
});
