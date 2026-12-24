import { pickPublicErrorDetails } from '../public-error-details.utility';

describe('pickPublicErrorDetails', () => {
  it('sends the allow-listed figures and nothing else', () => {
    expect(
      pickPublicErrorDetails({
        min: 1,
        max: null,
        currentVersion: 3,
        limit: 10,
        windowSeconds: 3600,
        triedModels: ['a/b'],
        raw: 'text',
      }),
    ).toEqual({ min: 1, max: null, currentVersion: 3, limit: 10, windowSeconds: 3600 });
  });

  it.each([undefined, null, 'text', { limit: 'x'.repeat(9), currentVersion: '1' }])(
    'sends nothing for %o',
    (details) => {
      expect(pickPublicErrorDetails(details)).toEqual({});
    },
  );
});
