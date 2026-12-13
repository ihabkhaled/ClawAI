import { describe, expect, it, vi } from 'vitest';

import { PlatformModelChoiceProblem } from '../enums/platform-model-choice-problem.enum';
import { PlatformModelChoiceService } from '../services/platform-model-choice.service';
import type { PlatformModelChain } from '../types/platform-model-choice.types';

const gemini = { connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' };
const gemma = { connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' };
const fresh = { connector: 'GEMINI', model: 'gemini-9-pro', style: 'OPENAI_COMPAT' };

function chains(
  vision: PlatformModelChain['next'],
  text: PlatformModelChain['next'],
  saved: { vision?: PlatformModelChain['next']; text?: PlatformModelChain['next'] } = {},
): PlatformModelChain[] {
  return [
    { path: 'chains.vision', needsVision: true, next: vision, saved: saved.vision ?? [gemini] },
    { path: 'chains.text', needsVision: false, next: text, saved: saved.text ?? [gemma] },
  ];
}

/** Everything asked about is offered and reads images, unless a test says otherwise. */
function build(options: { isOffered?: boolean; isDown?: boolean; vision?: string[] | null } = {}) {
  const exposedKeys = vi.fn(async (picks: { provider: string; model: string }[]) => {
    if (options.isDown === true) {
      return null;
    }
    const offered = options.isOffered === false ? [] : picks;
    return new Set(offered.map((pick) => JSON.stringify([pick.provider, pick.model])));
  });
  const visionKeys = vi.fn(async () =>
    options.vision === null
      ? null
      : new Set(options.vision ?? ['GEMINI/gemini-9-pro', 'GEMINI/gemini-3.1-flash-lite']),
  );
  const service = new PlatformModelChoiceService({ exposedKeys, visionKeys } as never);
  return { service, exposedKeys, visionKeys };
}

describe('PlatformModelChoiceService', () => {
  it('accepts unchanged entries without asking the catalog, even when it is down', async () => {
    const { service, exposedKeys, visionKeys } = build({ isDown: true, vision: null });
    await expect(service.refusalOf(chains([gemini], [gemma]))).resolves.toBeNull();
    expect(exposedKeys).not.toHaveBeenCalled();
    expect(visionKeys).not.toHaveBeenCalled();
  });

  it('treats a reorder as unchanged', async () => {
    const { service, exposedKeys } = build({ isDown: true });
    await expect(
      service.refusalOf(chains([gemini], [gemma, gemini], { text: [gemini, gemma] })),
    ).resolves.toBeNull();
    expect(exposedKeys).not.toHaveBeenCalled();
  });

  it('refuses a style that does not match its connector, unchanged entries included', async () => {
    const bad = { ...gemini, style: 'OLLAMA' };
    const { service } = build();
    await expect(service.refusalOf(chains([bad], [gemma], { vision: [bad] }))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.STYLE_MISMATCH,
      fields: ['chains.vision.0.style'],
    });
    expect(service.styleRefusalOf(chains([bad], [gemma]))?.problem).toBe(
      PlatformModelChoiceProblem.STYLE_MISMATCH,
    );
  });

  it('saves the corrected style of an already saved model while the catalog is down', async () => {
    const { service } = build({ isDown: true, vision: null });
    await expect(
      service.refusalOf(chains([gemini], [gemma], { vision: [{ ...gemini, style: 'OLLAMA' }] })),
    ).resolves.toBeNull();
  });

  it('refuses a new entry of a connector no platform client dials', async () => {
    const other = { connector: 'OPENAI', model: 'gpt-5', style: 'OPENAI_COMPAT' };
    const { service } = build();
    await expect(service.refusalOf(chains([gemini], [gemma, other]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.UNKNOWN_MODEL,
      fields: ['chains.text.1'],
    });
  });

  it('keeps an unchanged entry of such a connector', async () => {
    const other = { connector: 'OPENAI', model: 'gpt-5', style: 'OPENAI_COMPAT' };
    const { service } = build({ isDown: true });
    await expect(
      service.refusalOf(chains([gemini], [other], { text: [other] })),
    ).resolves.toBeNull();
  });

  it.each(['imagen-4.0-generate-001', 'veo-3.0-generate-001', 'gemini-2.5-flash-preview-tts'])(
    'refuses the media generator %s: no platform client can call it',
    async (model) => {
      const { service, exposedKeys } = build();
      await expect(
        service.refusalOf(chains([gemini], [gemma, { ...fresh, model }])),
      ).resolves.toEqual({
        problem: PlatformModelChoiceProblem.UNKNOWN_MODEL,
        fields: ['chains.text.1'],
      });
      expect(exposedKeys).not.toHaveBeenCalled();
    },
  );

  it('refuses a new model the catalog does not offer', async () => {
    const { service } = build({ isOffered: false });
    await expect(service.refusalOf(chains([fresh], [gemma]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.UNKNOWN_MODEL,
      fields: ['chains.vision.0'],
    });
  });

  it('refuses a model moved into the frame chain that does not read images', async () => {
    const { service } = build({ vision: ['GEMINI/gemini-3.1-flash-lite'] });
    await expect(service.refusalOf(chains([gemini, gemma], [gemma]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.NOT_VISION,
      fields: ['chains.vision.1'],
    });
  });

  it('reads vision from the catalog capability under any spelling of the model id', async () => {
    const prefixed = { ...fresh, model: 'models/gemini-9-pro' };
    const { service } = build();
    await expect(service.refusalOf(chains([prefixed], [gemma]))).resolves.toBeNull();
  });

  it('does not ask which models read images for a text-only change', async () => {
    const { service, visionKeys } = build({ vision: null });
    await expect(service.refusalOf(chains([gemini], [gemma, fresh]))).resolves.toBeNull();
    expect(visionKeys).not.toHaveBeenCalled();
  });

  it.each([
    ['the offer list', { isDown: true }],
    ['the capability list', { vision: null }],
  ])('never accepts a new entry when %s cannot be read', async (_name, options) => {
    const { service } = build(options);
    await expect(service.refusalOf(chains([fresh], [gemma]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.CATALOG_UNAVAILABLE,
      fields: ['chains.vision.0'],
    });
  });
});

describe('a speech chain (needsAudio)', () => {
  const heard = { connector: 'GEMINI', model: 'gemini-3.5-flash', style: 'OPENAI_COMPAT' };
  const mute = { connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' };

  function speechChain(
    next: PlatformModelChain['next'],
    saved: PlatformModelChain['next'] = [],
  ): PlatformModelChain[] {
    return [{ path: 'chains.speech', needsVision: false, needsAudio: true, next, saved }];
  }

  function buildSpeech(audio: string[] | null) {
    const exposedKeys = vi.fn(
      async (picks: { provider: string; model: string }[]) =>
        new Set(picks.map((pick) => JSON.stringify([pick.provider, pick.model]))),
    );
    const visionKeys = vi.fn(async () => new Set<string>());
    const audioKeys = vi.fn(async () => (audio === null ? null : new Set(audio)));
    const service = new PlatformModelChoiceService(
      { exposedKeys, visionKeys } as never,
      {
        audioKeys,
      } as never,
    );
    return { service, audioKeys };
  }

  it('accepts a new model that hears audio', async () => {
    const { service } = buildSpeech(['GEMINI/gemini-3.5-flash']);
    await expect(service.refusalOf(speechChain([heard]))).resolves.toBeNull();
  });

  it('refuses a new model that does not hear audio as an unknown model', async () => {
    const { service } = buildSpeech(['GEMINI/gemini-3.5-flash']);
    await expect(service.refusalOf(speechChain([heard, mute]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.UNKNOWN_MODEL,
      fields: ['chains.speech.1'],
    });
  });

  it('refuses a connector file-service sends no audio to, before any catalog call', async () => {
    const other = { connector: 'ANTHROPIC', model: 'claude-x', style: 'ANTHROPIC' };
    const { service, audioKeys } = buildSpeech(['ANTHROPIC/claude-x']);
    await expect(service.refusalOf(speechChain([other]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.UNKNOWN_MODEL,
      fields: ['chains.speech.0'],
    });
    expect(audioKeys).not.toHaveBeenCalled();
  });

  it('never accepts a new entry while the audio catalog cannot be read', async () => {
    const { service } = buildSpeech(null);
    await expect(service.refusalOf(speechChain([heard]))).resolves.toEqual({
      problem: PlatformModelChoiceProblem.CATALOG_UNAVAILABLE,
      fields: ['chains.speech.0'],
    });
  });

  it('refuses a speech entry when no audio catalog exists at all', async () => {
    const service = new PlatformModelChoiceService({
      exposedKeys: async (picks: { provider: string; model: string }[]) =>
        new Set(picks.map((pick) => JSON.stringify([pick.provider, pick.model]))),
      visionKeys: async () => new Set<string>(),
    } as never);
    await expect(service.refusalOf(speechChain([heard]))).resolves.toMatchObject({
      problem: PlatformModelChoiceProblem.CATALOG_UNAVAILABLE,
    });
  });

  it('does not ask about an entry the active version already holds, even with the catalog down', async () => {
    const { service, audioKeys } = buildSpeech(null);
    await expect(service.refusalOf(speechChain([heard], [heard]))).resolves.toBeNull();
    expect(audioKeys).not.toHaveBeenCalled();
  });

  it('does not ask for audio on a chain that needs none', async () => {
    const { service, audioKeys } = buildSpeech(null);
    await expect(service.refusalOf(chains([gemini], [gemma]))).resolves.toBeNull();
    expect(audioKeys).not.toHaveBeenCalled();
  });
});
