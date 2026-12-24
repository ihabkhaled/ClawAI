import { creditMediaQuoteSchema } from '../credit-media-quote.dto';

const item = { provider: 'GEMINI', model: 'gemini-omni-1.2-flash@720p', videoSeconds: 8 };

describe('creditMediaQuoteSchema', () => {
  it('accepts counted units and defaults the others to 0', () => {
    const parsed = creditMediaQuoteSchema.parse({ items: [item] });

    expect(parsed.items[0]).toMatchObject({ videoSeconds: 8, imageUnits: 0, ttsCharacters: 0 });
  });

  it.each([
    ['a negative count', { items: [{ ...item, videoSeconds: -1 }] }],
    ['a fractional count', { items: [{ ...item, videoSeconds: 7.5 }] }],
    ['a count over the bound', { items: [{ ...item, videoSeconds: 301 }] }],
    ['no items', { items: [] }],
    ['too many items', { items: Array.from({ length: 65 }, () => item) }],
    ['an empty model', { items: [{ ...item, model: '' }] }],
    [
      'a field it does not know (a price sent by the caller)',
      { items: [{ ...item, priceMicroUsd: 1 }] },
    ],
    ['a top-level field it does not know', { items: [item], marginBps: 0 }],
  ])('refuses %s', (_name, body) => {
    expect(creditMediaQuoteSchema.safeParse(body).success).toBe(false);
  });
});
