import { describe, expect, it } from 'vitest';

import {
  IMAGE_CAPABILITIES,
  IMAGE_MODEL_OPTIONS,
  IMAGE_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR,
} from '@/constants/image.constants';

// OpenAI retired DALL-E for new API keys; offering it produced
// "The model 'dall-e-3' does not exist" on every pick.
describe('image model options', () => {
  it('never offers a retired DALL-E model', () => {
    const models = [...IMAGE_MODEL_OPTIONS, ...IMAGE_CAPABILITIES].map((o) => o.model);
    expect(models.some((m) => m.startsWith('dall-e'))).toBe(false);
  });

  it("offers OpenAI's current image model, matching image-service", () => {
    expect(IMAGE_MODEL_OPTIONS.find((o) => o.provider === 'IMAGE_OPENAI')?.model).toBe(
      'gpt-image-2.6-flare',
    );
    expect(IMAGE_CAPABILITIES.find((c) => c.requiresConnector === 'OPENAI')?.model).toBe(
      'gpt-image-2.6-flare',
    );
  });

  it("offers Gemini's current image model and never a closed one", () => {
    expect(IMAGE_MODEL_OPTIONS.find((o) => o.provider === 'IMAGE_GEMINI')?.model).toBe(
      'gemini-nano-banana-2.1',
    );
    const models = [...IMAGE_MODEL_OPTIONS, ...IMAGE_CAPABILITIES].map((o) => o.model);
    expect(models).not.toContain('gemini-2.5-flash-image');
    expect(models).not.toContain('gpt-image-1');
  });

  it('recognises the Nano Banana id as a Gemini image output model', () => {
    const pattern = IMAGE_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR.get('GEMINI');
    expect(pattern?.test('gemini-nano-banana-2.1')).toBe(true);
    expect(pattern?.test('models/gemini-nano-banana-2.1')).toBe(true);
  });
});
