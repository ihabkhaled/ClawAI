import {
  tunableSettingHistoryQuerySchema,
  tunableSettingKeyParamSchema,
  tunableSettingResetSchema,
  tunableSettingUpdateSchema,
} from '../tunable-settings.dto';

describe('tunable settings DTOs', () => {
  it('accepts a value, a reason and the version the caller read', () => {
    const parsed = tunableSettingUpdateSchema.safeParse({
      value: 12,
      reason: 'raise the cap',
      expectedVersion: 3,
    });
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['no reason', { value: 12, expectedVersion: 3 }],
    ['a blank reason', { value: 12, reason: '   ', expectedVersion: 3 }],
    ['no expectedVersion', { value: 12, reason: 'why' }],
    ['a negative expectedVersion', { value: 12, reason: 'why', expectedVersion: -1 }],
    ['a fractional expectedVersion', { value: 12, reason: 'why', expectedVersion: 1.5 }],
    [
      "an unknown field (the actor is never the body's to say)",
      { value: 12, reason: 'why', expectedVersion: 1, actor: 'x' },
    ],
    ['an object as the value', { value: { n: 1 }, reason: 'why', expectedVersion: 1 }],
    ['a reason over 500 characters', { value: 12, reason: 'x'.repeat(501), expectedVersion: 1 }],
  ])('refuses an update with %s', (_name, body) => {
    expect(tunableSettingUpdateSchema.safeParse(body).success).toBe(false);
  });

  it('demands a reason on a reset too, and lets the version be left out', () => {
    expect(tunableSettingResetSchema.safeParse({ reason: 'back to default' }).success).toBe(true);
    expect(tunableSettingResetSchema.safeParse({}).success).toBe(false);
    expect(tunableSettingResetSchema.safeParse({ reason: ' ' }).success).toBe(false);
  });

  it('accepts only a key that looks like <scope>.<name>', () => {
    expect(
      tunableSettingKeyParamSchema.safeParse({ key: 'chat.generationConcurrencyMaxPerUser' })
        .success,
    ).toBe(true);
    for (const key of ['', 'nodot', 'chat.', 'Chat.x', 'chat..x', '../etc/passwd']) {
      expect(tunableSettingKeyParamSchema.safeParse({ key }).success).toBe(false);
    }
  });

  it('bounds the history page: default 50, at most 200, never below 1', () => {
    expect(tunableSettingHistoryQuerySchema.parse({}).limit).toBe(50);
    expect(tunableSettingHistoryQuerySchema.parse({ limit: '25' }).limit).toBe(25);
    for (const limit of ['0', '201', '-3', 'abc', '1.5']) {
      expect(tunableSettingHistoryQuerySchema.safeParse({ limit }).success).toBe(false);
    }
  });
});
