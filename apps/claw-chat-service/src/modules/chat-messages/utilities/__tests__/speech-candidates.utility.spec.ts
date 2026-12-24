import { SpeechProvider } from '../../../../common/enums';
import { speechVoiceFor } from '../speech-candidates.utility';

const openRouter = (model: string) => ({
  provider: SpeechProvider.OPENROUTER,
  model,
  timeoutMs: 1_000,
  maxTokens: 1,
});

describe('speechVoiceFor, OpenRouter', () => {
  it.each([
    ['elevenlabs/eleven-v4-turbo', null, 'sarah'],
    ['elevenlabs/eleven-v4-turbo', 'Puck', 'sarah'],
    ['elevenlabs/eleven-v4', 'George', 'george'],
    ['qwen/qwen-audio-3.1-tts-plus', null, 'longanhuan_v3.1'],
    ['x-ai/grok-voice-tts-1.0', 'rex', 'rex'],
    ['qwen/qwen-audio-3.1-tts-next', 'sarah', ''],
  ])('reads %s with a voice it takes (picked %s)', (model, picked, voice) => {
    expect(speechVoiceFor(openRouter(model), picked)).toBe(voice);
  });
});
