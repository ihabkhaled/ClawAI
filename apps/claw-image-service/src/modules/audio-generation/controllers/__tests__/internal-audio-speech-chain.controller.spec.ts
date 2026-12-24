import { InternalAudioSpeechChainController } from '../internal-audio-speech-chain.controller';
import { AudioSettingsService } from '../../services/audio-settings.service';

describe('InternalAudioSpeechChainController', () => {
  it('serves the seeded list with connector names, model ids and the speech timeout', () => {
    const controller = new InternalAudioSpeechChainController(new AudioSettingsService());

    const wire = controller.speechChain();

    expect(wire.map((row) => [row.provider, row.modelAlias])).toEqual([
      ['GROK', 'grok-tts'],
      ['OPENROUTER', 'elevenlabs/eleven-v4-turbo'],
      ['GEMINI', 'gemini-3.8-flash-tts'],
      ['GEMINI', 'gemini-3.8-flash-lite-tts'],
    ]);
    expect(wire.every((row) => row.timeoutMs === 180_000 && row.maxTokens > 0)).toBe(true);
  });

  it('follows the admin order of the registry slots', () => {
    const settings = new AudioSettingsService({
      readMediaSetting: (key: string) =>
        key === 'media.speech.voice1Model' ? 'gemini-3.8-flash-tts' : undefined,
    } as never);

    const wire = new InternalAudioSpeechChainController(settings).speechChain();

    expect(wire[0]).toMatchObject({ provider: 'GEMINI', modelAlias: 'gemini-3.8-flash-tts' });
  });
});
