import { highlightSourceFetchBodySchema } from '../schemas/highlight-source-fetch.schema';

const body = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  enabled: true,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutSeconds: 120,
  ...patch,
});

describe('highlightSourceFetchBodySchema', () => {
  it('accepts the defaults, with and without a token', () => {
    expect(highlightSourceFetchBodySchema.safeParse(body()).success).toBe(true);
    expect(
      highlightSourceFetchBodySchema.safeParse(body({ apiToken: 'fake-fetch-key-x' })).success,
    ).toBe(true);
    expect(highlightSourceFetchBodySchema.safeParse(body({ clearToken: true })).success).toBe(true);
  });

  it.each([360, 480, 720, 1080])('accepts quality %i', (quality) => {
    expect(highlightSourceFetchBodySchema.safeParse(body({ quality })).success).toBe(true);
  });

  it.each([144, 240, 1440, 0, -720, 720.5, '720', null])('refuses quality %s', (quality) => {
    expect(highlightSourceFetchBodySchema.safeParse(body({ quality })).success).toBe(false);
  });

  it.each([
    ['maxAttemptsPerJob', 1, true],
    ['maxAttemptsPerJob', 5, true],
    ['maxAttemptsPerJob', 0, false],
    ['maxAttemptsPerJob', 6, false],
    ['maxAttemptsPerJob', 1.5, false],
    ['maxCallsPerDay', 0, true],
    ['maxCallsPerDay', 100_000, true],
    ['maxCallsPerDay', -1, false],
    ['maxCallsPerDay', 100_001, false],
    ['requestTimeoutSeconds', 30, true],
    ['requestTimeoutSeconds', 300, true],
    ['requestTimeoutSeconds', 29, false],
    ['requestTimeoutSeconds', 301, false],
  ])('%s = %s is accepted: %s', (field, value, accepted) => {
    expect(highlightSourceFetchBodySchema.safeParse(body({ [field]: value })).success).toBe(
      accepted,
    );
  });

  it.each([
    ['empty', ''],
    ['with a space', 'apify api'],
    ['with a newline', 'apify\napi'],
    ['too long', 'a'.repeat(201)],
  ])('refuses a token %s', (_name, apiToken) => {
    expect(highlightSourceFetchBodySchema.safeParse(body({ apiToken })).success).toBe(false);
  });

  it('accepts a token of exactly the longest length', () => {
    expect(
      highlightSourceFetchBodySchema.safeParse(body({ apiToken: 'a'.repeat(200) })).success,
    ).toBe(true);
  });

  it('refuses an unknown field and a missing required one', () => {
    expect(highlightSourceFetchBodySchema.safeParse(body({ extra: 1 })).success).toBe(false);
    const { enabled: _enabled, ...withoutEnabled } = body();
    expect(highlightSourceFetchBodySchema.safeParse(withoutEnabled).success).toBe(false);
  });
});
