import { isSecretLikeSettingKey } from '../tunable-setting-key.utility';

describe('isSecretLikeSettingKey', () => {
  it.each([
    'demo.apiKey',
    'demo.api_key',
    'demo.captchaSecret',
    'demo.tokenWindow',
    'demo.PASSWORD',
    'demo.privateKeyTtl',
    'demo.credentialAge',
  ])('treats %s as secret-like', (key) => {
    expect(isSecretLikeSettingKey(key)).toBe(true);
  });

  it.each(['demo.limit', 'demo.ceiling', 'payment.outboxDrainBatchSize'])(
    'treats %s as an ordinary number',
    (key) => {
      expect(isSecretLikeSettingKey(key)).toBe(false);
    },
  );
});
