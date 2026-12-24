import {
  answeredVoiceOf,
  speechChainOfModels,
  speechEntryOfModel,
  speechVoiceForEntry,
  vendorVoiceFor,
} from '../audio-speech-chain.utility';

describe('speechEntryOfModel', () => {
  it('knows the xAI price key, a Gemini id and an OpenRouter id', () => {
    expect(speechEntryOfModel('grok-tts')?.provider).toBe('AUDIO_XAI');
    expect(speechEntryOfModel('gemini-3.8-flash-tts')).toMatchObject({
      provider: 'AUDIO_GEMINI',
      voiceCatalog: 'GEMINI',
    });
    expect(speechEntryOfModel(' elevenlabs/eleven-v4-turbo ')).toMatchObject({
      provider: 'AUDIO_OPENROUTER',
      model: 'elevenlabs/eleven-v4-turbo',
    });
  });

  it('knows no OpenAI speech model and no bare unknown id', () => {
    expect(speechEntryOfModel('gpt-4o-mini-tts')).toBeUndefined();
    expect(speechEntryOfModel('tts-1')).toBeUndefined();
    expect(speechEntryOfModel('')).toBeUndefined();
  });
});

describe('speechChainOfModels', () => {
  it('keeps the order, drops repeats and ids no adapter serves', () => {
    expect(
      speechChainOfModels(['gemini-3.8-flash-tts', 'nope', 'grok-tts', 'gemini-3.8-flash-tts']).map(
        (entry) => entry.model,
      ),
    ).toEqual(['gemini-3.8-flash-tts', 'grok-tts']);
  });
});

describe('speechVoiceForEntry', () => {
  const gemini = speechEntryOfModel('gemini-3.8-flash-tts');
  const xai = speechEntryOfModel('grok-tts');
  const eleven = speechEntryOfModel('elevenlabs/eleven-v4-turbo');

  it('gives Gemini the picked Gemini voice, else Kore', () => {
    expect(speechVoiceForEntry(gemini!, 'Puck')).toBe('Puck');
    expect(speechVoiceForEntry(gemini!, 'alloy')).toBe('Kore');
    expect(speechVoiceForEntry(gemini!, '')).toBe('Kore');
  });

  it('gives xAI only its own voices, whatever the case', () => {
    expect(speechVoiceForEntry(xai!, 'Rex')).toBe('rex');
    expect(speechVoiceForEntry(xai!, 'Puck')).toBe('');
    expect(speechVoiceForEntry(xai!, '')).toBe('');
  });

  it('keeps a picked voice the OpenRouter model has, else names that model default', () => {
    expect(speechVoiceForEntry(eleven!, 'George')).toBe('george');
    expect(speechVoiceForEntry(eleven!, 'rex')).toBe('sarah');
    expect(speechVoiceForEntry(eleven!, '')).toBe('sarah');
  });

  it('gives a model with no voice list nothing', () => {
    expect(speechVoiceForEntry(speechEntryOfModel('fish-audio/s1')!, 'rex')).toBe('');
  });
});

describe('vendorVoiceFor', () => {
  it('keeps the pick for one named vendor, and drops a word that is no voice', () => {
    expect(vendorVoiceFor('AUDIO_OPENROUTER', 'elevenlabs/eleven-v4', 'brian')).toBe('brian');
    expect(vendorVoiceFor('AUDIO_OPENROUTER', 'elevenlabs/eleven-v4', 'calm')).toBe('sarah');
    expect(vendorVoiceFor('AUDIO_XAI', 'grok-tts', 'Rex')).toBe('rex');
    expect(vendorVoiceFor('AUDIO_XAI', 'grok-tts', 'calm')).toBeNull();
    expect(vendorVoiceFor('AUDIO_OPENAI', 'tts-1', 'calm')).toBe('alloy');
    expect(vendorVoiceFor('AUDIO_GEMINI', 'gemini-3.8-flash-tts', null)).toBe('Kore');
  });
});

describe('answeredVoiceOf', () => {
  it('names the default voice of xAI and nothing for an unknown default', () => {
    expect(answeredVoiceOf('AUDIO_XAI', '')).toBe('eve');
    expect(answeredVoiceOf('AUDIO_OPENROUTER', '')).toBeNull();
    expect(answeredVoiceOf('AUDIO_GEMINI', 'Kore')).toBe('Kore');
  });
});
