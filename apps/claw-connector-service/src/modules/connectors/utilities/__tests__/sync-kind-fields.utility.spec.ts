import { describe, expect, it } from 'vitest';
import type { NormalizedModel } from '../../types/connectors.types';
import { syncKindFields } from '../sync-kind-fields.utility';

const model = (
  modelKey: string,
  kind?: NormalizedModel['kind'],
  kindReason?: string,
): NormalizedModel => ({ modelKey, kind, kindReason }) as NormalizedModel;

describe('syncKindFields', () => {
  it('writes nothing for a chat model, so the stored kind and reason stand', () => {
    expect(syncKindFields(model('gemini-2.5-pro', 'CHAT'), true, 'GEMINI')).toEqual({});
  });

  it("stores the adapter's own reason with its verdict and unexposes on update", () => {
    expect(
      syncKindFields(
        model('models/gemini-decision-1', 'TOOL', 'Google lists only: createDecision'),
        true,
        'GEMINI',
      ),
    ).toEqual({
      kind: 'TOOL',
      exposure: 'UNEXPOSED',
      kindReason: 'Google lists only: createDecision',
    });
  });

  it('falls back to a generic adapter reason when the adapter gave none', () => {
    expect(syncKindFields(model('aqa', 'TOOL'), false, 'GEMINI')).toMatchObject({
      kind: 'TOOL',
      kindReason: 'The provider lists this model as TOOL',
    });
  });

  it('names the id pattern when only the id rule classified it', () => {
    expect(syncKindFields(model('text-embedding-3-large'), true, 'OPENAI')).toEqual({
      kind: 'EMBEDDING',
      kindReason: 'Model id matches the EMBEDDING name pattern',
    });
  });
});

describe('syncKindFields for media models', () => {
  it.each([
    ['OPENAI', 'gpt-image-2.6-flare', 'IMAGE'],
    ['OPENAI', 'whisper-1', 'TRANSCRIPTION'],
    ['OPENAI', 'tts-1', 'AUDIO'],
    ['GROK', 'grok-imagine-image', 'IMAGE'],
    ['GROK', 'grok-imagine-video', 'VIDEO'],
    ['GEMINI', 'models/gemini-3-pro-image', 'IMAGE'],
    ['GEMINI', 'models/gemini-omni-1.1-flash', 'VIDEO'],
    ['GEMINI', 'models/gemini-transcribe-1', 'TRANSCRIPTION'],
  ])('%s %s is written as %s on create and on update, never unexposed', (provider, id, kind) => {
    expect(syncKindFields(model(id, 'CHAT'), false, provider)).toMatchObject({ kind });
    const update = syncKindFields(model(id, 'CHAT'), true, provider);
    expect(update).toMatchObject({ kind });
    expect(update).not.toHaveProperty('exposure');
  });

  it('turns a Gemini decision model into DECISION with its reason, and Imagen predict into IMAGE', () => {
    expect(
      syncKindFields(
        model('models/gemini-decision-1', 'DECISION', 'Google lists only: createDecision'),
        true,
        'GEMINI',
      ),
    ).toEqual({ kind: 'DECISION', kindReason: 'Google lists only: createDecision' });
    expect(
      syncKindFields(model('models/imagen-4.0-generate', 'TOOL'), true, 'GEMINI'),
    ).toMatchObject({ kind: 'IMAGE' });
  });

  it('classes the Ollama and Hugging Face decision ids as DECISION by id', () => {
    expect(syncKindFields(model('clef-2'), false, 'OLLAMA')).toMatchObject({ kind: 'DECISION' });
    expect(syncKindFields(model('clef'), false, 'OLLAMA')).toMatchObject({ kind: 'DECISION' });
  });
});
