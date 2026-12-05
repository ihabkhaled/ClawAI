import { describe, expect, it } from 'vitest';
import { WatchdogHttpError } from '../types/http-route.types.js';
import { validateWatchdogSettingsUpdateBody } from '../validation/validate-watchdog-settings-update.js';

describe('validateWatchdogSettingsUpdateBody', () => {
  it('accepts an empty object (every field optional)', () => {
    expect(validateWatchdogSettingsUpdateBody({})).toEqual({});
  });

  it('accepts all fields set with correct types', () => {
    const result = validateWatchdogSettingsUpdateBody({
      rowLevelFlaggingEnabled: true,
      autoActionEnabled: true,
      autoActionConfirmationPhrase: 'ENABLE AUTO ACTION',
    });
    expect(result).toEqual({
      rowLevelFlaggingEnabled: true,
      autoActionEnabled: true,
      autoActionConfirmationPhrase: 'ENABLE AUTO ACTION',
    });
  });

  it('rejects wrong types for each field', () => {
    expect(() => validateWatchdogSettingsUpdateBody({ rowLevelFlaggingEnabled: 'yes' })).toThrow(
      WatchdogHttpError,
    );
    expect(() => validateWatchdogSettingsUpdateBody({ autoActionEnabled: 1 })).toThrow(
      WatchdogHttpError,
    );
    expect(() => validateWatchdogSettingsUpdateBody({ autoActionConfirmationPhrase: 123 })).toThrow(
      WatchdogHttpError,
    );
  });

  it('rejects a non-object body', () => {
    expect(() => validateWatchdogSettingsUpdateBody(null)).toThrow(WatchdogHttpError);
    expect(() => validateWatchdogSettingsUpdateBody([])).toThrow(WatchdogHttpError);
  });
});
