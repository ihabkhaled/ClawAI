import {
  tunableSettingHistoryQuerySchema,
  tunableSettingKeyParamSchema,
  tunableSettingResetSchema,
  tunableSettingUpdateSchema,
} from '../tunable-settings.dto';

describe('tunable settings DTO schemas', () => {
  it('accepts an update with a value, a reason and the version the page read', () => {
    expect(
      tunableSettingUpdateSchema.safeParse({ value: 8, reason: 'raise', expectedVersion: 1 })
        .success,
    ).toBe(true);
  });

  it.each([undefined, '', '   '])('refuses an update whose reason is %j', (reason) => {
    const result = tunableSettingUpdateSchema.safeParse({ value: 8, reason, expectedVersion: 1 });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('reason is required');
  });

  it('refuses an update with no expected version', () => {
    expect(tunableSettingUpdateSchema.safeParse({ value: 8, reason: 'raise' }).success).toBe(false);
  });

  it('demands a reason for a reset too, and takes the version when the page sends it', () => {
    expect(tunableSettingResetSchema.safeParse({}).success).toBe(false);
    expect(tunableSettingResetSchema.safeParse({ reason: 'back' }).success).toBe(true);
    expect(
      tunableSettingResetSchema.safeParse({ reason: 'back', expectedVersion: 3 }).success,
    ).toBe(true);
  });

  it('takes only a key that looks like <scope>.<name>', () => {
    expect(tunableSettingKeyParamSchema.safeParse({ key: 'demo.limit' }).success).toBe(true);
    expect(tunableSettingKeyParamSchema.safeParse({ key: 'nodot' }).success).toBe(false);
    expect(tunableSettingKeyParamSchema.safeParse({ key: '../etc' }).success).toBe(false);
    expect(tunableSettingKeyParamSchema.safeParse({ key: 'demo.limit', extra: 1 }).success).toBe(
      false,
    );
  });

  it('defaults the history page size and caps it, so one request cannot read the audit table', () => {
    expect(tunableSettingHistoryQuerySchema.parse({}).limit).toBe(50);
    expect(tunableSettingHistoryQuerySchema.parse({ limit: '200' }).limit).toBe(200);
    expect(tunableSettingHistoryQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(tunableSettingHistoryQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(tunableSettingHistoryQuerySchema.safeParse({ limit: '1.5' }).success).toBe(false);
  });
});
