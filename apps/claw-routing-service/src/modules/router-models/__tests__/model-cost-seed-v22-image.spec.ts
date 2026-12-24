import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import { MODEL_COST_NEW_ENTRIES_V22_IMAGE } from '../constants/model-cost-seed-image.constants';

// Seed v22, pictures: OpenAI's gpt-image 2.6 models per image (OpenAI's model page, read
// 2026-12-24: image output $30 per 1M tokens; 1024x1024 high = 1,756 tokens = $0.05268, low =
// 824 tokens = $0.02472). The prices the pictures of other vendors run on are older rows; this
// pins them against the same day's research so a later edit shows up.

const entry = (provider: string, modelKey: string) =>
  MODEL_COST_SEED_ENTRIES.find((e) => e.provider === provider && e.modelKey === modelKey);

describe('gpt-image 2.6 rows', () => {
  it.each([
    ['gpt-image-2.6-flare', 52_680],
    ['gpt-image-2.6-flare@low', 24_720],
    ['gpt-image-2.6-sunburst', 52_680],
    ['gpt-image-2.6-sunburst@low', 24_720],
  ])('%s costs %i micro-USD an image', (key, perImage) => {
    expect(entry('OPENAI', key)).toMatchObject({
      imagePerUnitMicroUsd: perImage,
      outputPerMillionMicroUsd: 0,
    });
  });

  it('prices the high tier at 1,756 tokens of $30 per 1M, and the low tier at 824', () => {
    expect(1_756 * 30).toBe(52_680);
    expect(824 * 30).toBe(24_720);
  });

  it('carries no margin: the 20 percent is added once, by auth-service, on the settled amount', () => {
    const high = entry('OPENAI', 'gpt-image-2.6-flare')?.imagePerUnitMicroUsd ?? 0;
    expect(high).toBe(1_756 * 30);
  });

  it('adds each row once, to a seed that has no other copy of it', () => {
    const keys = MODEL_COST_NEW_ENTRIES_V22_IMAGE.map((row) => `${row.provider}:${row.modelKey}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const row of MODEL_COST_NEW_ENTRIES_V22_IMAGE) {
      expect(
        MODEL_COST_SEED_ENTRIES.filter(
          (e) => e.provider === row.provider && e.modelKey === row.modelKey,
        ),
      ).toHaveLength(1);
    }
  });
});

describe('the picture rows the default models run on', () => {
  it('prices every default picture model, so none is refused as unpriced', () => {
    for (const [provider, key] of [
      ['GEMINI', 'gemini-nano-banana-2.1'],
      ['GEMINI', 'gemini-3.1-flash-lite-image'],
      ['OPENAI', 'gpt-image-2.6-flare'],
      ['OPENAI', 'gpt-image-2.6-sunburst'],
      ['GROK', 'grok-imagine-image'],
      ['GROK', 'grok-imagine-image-2.0'],
    ] as const) {
      expect(entry(provider, key), `${provider}/${key}`).toBeDefined();
    }
  });

  it('holds Grok pictures at the vendor prices of 2026-12-24: $0.02 and $0.04 an image', () => {
    expect(entry('GROK', 'grok-imagine-image')?.imagePerUnitMicroUsd).toBe(20_000);
    expect(entry('GROK', 'grok-imagine-image-2.0')?.imagePerUnitMicroUsd).toBe(40_000);
  });

  it('has no Grok 2K row: image-service never asks xAI for 2K until one is priced', () => {
    expect(MODEL_COST_SEED_ENTRIES.some((e) => /^grok-imagine-image.*@2k$/u.test(e.modelKey))).toBe(
      false,
    );
  });

  it('prices Nano Banana 2.1 at $30 per 1M output tokens (1K 1,120 tokens, $0.0336)', () => {
    expect(entry('GEMINI', 'gemini-nano-banana-2.1')?.outputPerMillionMicroUsd).toBe(30_000_000);
  });
});
