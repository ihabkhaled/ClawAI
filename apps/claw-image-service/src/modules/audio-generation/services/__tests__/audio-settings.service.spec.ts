import { AudioKind } from '../../../../generated/prisma';
import { AudioSettingsService } from '../audio-settings.service';

const reading = (saved: Record<string, unknown>): AudioSettingsService =>
  new AudioSettingsService({ readMediaSetting: (key: string) => saved[key] } as never);

describe('AudioSettingsService', () => {
  it('serves the seeded defaults when the registry is not there', () => {
    const settings = new AudioSettingsService();

    expect(settings.speechChain().map((entry) => entry.model)).toEqual([
      'grok-tts',
      'elevenlabs/eleven-v4-turbo',
      'gemini-3.8-flash-tts',
      'gemini-3.8-flash-lite-tts',
    ]);
    expect(settings.speechChunkLetters()).toBe(2_000);
    expect(settings.maxLetters(AudioKind.SPEECH)).toBe(4_096);
    expect(settings.maxLetters(AudioKind.MUSIC)).toBe(4_000);
    expect(settings.styleMaxLetters(AudioKind.SPEECH)).toBe(200);
    expect(settings.timeoutMs(AudioKind.SPEECH)).toBe(180_000);
    expect(settings.timeoutMs(AudioKind.MUSIC)).toBe(300_000);
    expect(settings.musicFirstModel()).toBe('lyria-4');
    expect(settings.musicBackupModel()).toBe('lyria-3.5');
    expect(settings.isEnabled(AudioKind.SPEECH)).toBe(true);
    expect(settings.isEnabled(AudioKind.MUSIC)).toBe(true);
  });

  it('serves what the admin saved', () => {
    const settings = reading({
      'media.speech.voice1Model': 'gemini-3.8-flash-tts',
      'media.speech.chunkLetters': 900,
      'media.speech.maxLetters': 1_000,
      'media.music.maxLetters': 500,
      'media.speech.timeoutSeconds': 60,
      'media.music.timeoutSeconds': 120,
      'media.music.firstModel': 'lyria-5',
      'media.music.backupModel': 'lyria-4',
      'media.music.styleMaxLetters': 20,
    });

    expect(settings.speechChain()[0]?.model).toBe('gemini-3.8-flash-tts');
    expect(settings.speechChunkLetters()).toBe(900);
    expect(settings.maxLetters(AudioKind.SPEECH)).toBe(1_000);
    expect(settings.maxLetters(AudioKind.MUSIC)).toBe(500);
    expect(settings.timeoutMs(AudioKind.SPEECH)).toBe(60_000);
    expect(settings.timeoutMs(AudioKind.MUSIC)).toBe(120_000);
    expect(settings.musicFirstModel()).toBe('lyria-5');
    expect(settings.musicBackupModel()).toBe('lyria-4');
    expect(settings.styleMaxLetters(AudioKind.MUSIC)).toBe(20);
  });

  it('falls back to the default of one key whose read fails, and of one with the wrong kind', () => {
    const settings = new AudioSettingsService({
      readMediaSetting: (key: string) => {
        if (key === 'media.speech.chunkLetters') throw new Error('table down');
        return key === 'media.speech.maxLetters' ? 'many' : undefined;
      },
    } as never);

    expect(settings.speechChunkLetters()).toBe(2_000);
    expect(settings.maxLetters(AudioKind.SPEECH)).toBe(4_096);
  });

  it('serves the seeded list when every slot holds a model no adapter serves', () => {
    const settings = reading({
      'media.speech.voice1Model': 'x',
      'media.speech.voice2Model': 'y',
      'media.speech.voice3Model': 'z',
      'media.speech.voice4Model': 'w',
    });

    expect(settings.speechChain()).toHaveLength(4);
  });

  it('reports a switch that is off, the master or the kind', () => {
    expect(reading({ 'media.enabled': false }).isEnabled(AudioKind.SPEECH)).toBe(false);
    expect(reading({ 'media.music.enabled': false }).isEnabled(AudioKind.MUSIC)).toBe(false);
    expect(reading({ 'media.music.enabled': false }).isEnabled(AudioKind.SPEECH)).toBe(true);
  });
});
