import { vi } from 'vitest';

import { PaygMeter } from '../payg-meter';
import { readMediaQuote } from '../payg-media-quote';

function reply(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

const ITEMS = [
  { provider: 'GEMINI', model: 'gemini-omni-1.2-flash@720p', videoSeconds: 8 },
  { provider: 'GEMINI', model: 'lyria-4', imageUnits: 1 },
];

describe('readMediaQuote', () => {
  it('reads one verdict per asked item and sums them', () => {
    const quote = readMediaQuote(
      {
        items: [
          { status: 'PRICED', chargeMicroUsd: 667_239 },
          { status: 'PRICED', chargeMicroUsd: 120_000 },
        ],
        totalMicroUsd: 787_239,
      },
      2,
    );

    expect(quote).toEqual({
      items: [
        { status: 'PRICED', chargeMicroUsd: 667_239 },
        { status: 'PRICED', chargeMicroUsd: 120_000 },
      ],
      totalMicroUsd: 787_239,
      allPriced: true,
    });
  });

  it('marks the quote as not fully priced when one item has no price, never as free', () => {
    const quote = readMediaQuote(
      {
        items: [{ status: 'UNPRICED' }, { status: 'PRICED', chargeMicroUsd: 5 }],
        totalMicroUsd: 5,
      },
      2,
    );

    expect(quote?.allPriced).toBe(false);
  });

  it.each([
    ['a missing body', undefined],
    ['the wrong number of items', { items: [], totalMicroUsd: 0 }],
    [
      'a negative charge',
      {
        items: [{ status: 'PRICED', chargeMicroUsd: -1 }, { status: 'UNPRICED' }],
        totalMicroUsd: 0,
      },
    ],
    [
      'a fractional charge',
      {
        items: [{ status: 'PRICED', chargeMicroUsd: 1.5 }, { status: 'UNPRICED' }],
        totalMicroUsd: 1,
      },
    ],
    [
      'a charge as text',
      {
        items: [{ status: 'PRICED', chargeMicroUsd: '5' }, { status: 'UNPRICED' }],
        totalMicroUsd: 5,
      },
    ],
    [
      'a charge too large to be exact',
      {
        items: [{ status: 'PRICED', chargeMicroUsd: 2 ** 60 }, { status: 'UNPRICED' }],
        totalMicroUsd: 1,
      },
    ],
    [
      'an unknown status',
      { items: [{ status: 'FREE' }, { status: 'UNPRICED' }], totalMicroUsd: 0 },
    ],
    [
      'a bad total',
      { items: [{ status: 'UNPRICED' }, { status: 'UNPRICED' }], totalMicroUsd: Number.NaN },
    ],
  ])('refuses %s', (_name, raw) => {
    expect(readMediaQuote(raw, 2)).toBeNull();
  });
});

describe('PaygMeter.quoteMedia', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks auth-service once with the counted units and returns only the charge', async () => {
    const stub = vi.fn().mockResolvedValue(
      reply(200, {
        items: [
          { status: 'PRICED', chargeMicroUsd: 667_239 },
          { status: 'PRICED', chargeMicroUsd: 120_000 },
        ],
        totalMicroUsd: 787_239,
        allPriced: true,
      }),
    );
    vi.stubGlobal('fetch', stub);
    const meter = new PaygMeter({ authServiceUrl: 'https://auth.test', interServiceToken: 'tok' });

    const quote = await meter.quoteMedia(ITEMS);

    expect(stub).toHaveBeenCalledTimes(1);
    expect(String(stub.mock.calls[0]?.[0])).toBe(
      'https://auth.test/api/v1/internal/credit/media-quote',
    );
    expect(JSON.parse(String((stub.mock.calls[0]?.[1] as { body: string }).body))).toEqual({
      items: ITEMS,
    });
    expect(quote.totalMicroUsd).toBe(787_239);
  });

  it('throws when auth-service is down, so the caller refuses the job instead of starting it unpriced', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(503, null)));
    const meter = new PaygMeter({ authServiceUrl: 'https://auth.test', interServiceToken: 'tok' });

    await expect(meter.quoteMedia(ITEMS)).rejects.toThrow();
  });

  it('throws on an answer of the wrong shape', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, { items: [] })));
    const meter = new PaygMeter({ authServiceUrl: 'https://auth.test', interServiceToken: 'tok' });

    await expect(meter.quoteMedia(ITEMS)).rejects.toThrow('unexpected shape');
  });
});
