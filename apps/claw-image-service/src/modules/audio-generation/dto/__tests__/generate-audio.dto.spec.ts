import { generateAudioSchema } from '../generate-audio.dto';

const base = { userId: 'user-1', kind: 'SPEECH', provider: 'AUDIO_AUTO', prompt: 'Hello there' };

describe('generateAudioSchema', () => {
  it('takes the language, speed, style and instrumental choice', () => {
    const parsed = generateAudioSchema.parse({
      ...base,
      language: 'ar-EG',
      speed: 1.2,
      style: 'warm and slow',
      instrumental: false,
    });

    expect(parsed).toMatchObject({ language: 'ar-EG', speed: 1.2, style: 'warm and slow' });
  });

  it('refuses a language that is not a language tag', () => {
    expect(
      generateAudioSchema.safeParse({ ...base, language: 'Egyptian Arabic please' }).success,
    ).toBe(false);
    expect(generateAudioSchema.safeParse({ ...base, language: 'auto' }).success).toBe(true);
    expect(generateAudioSchema.safeParse({ ...base, language: 'zh-Hans-CN' }).success).toBe(true);
  });

  it('refuses a speed no vendor takes', () => {
    expect(generateAudioSchema.safeParse({ ...base, speed: 0.1 }).success).toBe(false);
    expect(generateAudioSchema.safeParse({ ...base, speed: 5 }).success).toBe(false);
  });

  it('lets music ask through AUDIO_AUTO and name no model or the word auto', () => {
    expect(generateAudioSchema.safeParse({ ...base, kind: 'MUSIC', model: 'auto' }).success).toBe(
      true,
    );
    expect(generateAudioSchema.safeParse({ ...base, kind: 'MUSIC' }).success).toBe(true);
    expect(
      generateAudioSchema.safeParse({
        ...base,
        kind: 'MUSIC',
        provider: 'AUDIO_GEMINI',
        model: 'lyria-4',
      }).success,
    ).toBe(true);
  });

  it('still refuses music on another provider and a speech model for music', () => {
    expect(
      generateAudioSchema.safeParse({ ...base, kind: 'MUSIC', provider: 'AUDIO_OPENAI' }).success,
    ).toBe(false);
    expect(generateAudioSchema.safeParse({ ...base, kind: 'MUSIC', model: 'tts-1' }).success).toBe(
      false,
    );
    expect(
      generateAudioSchema.safeParse({ ...base, provider: 'AUDIO_GEMINI', model: 'lyria-4' })
        .success,
    ).toBe(false);
  });

  it('refuses a music brief past the schema ceiling, the setting decides below it', () => {
    expect(
      generateAudioSchema.safeParse({ ...base, kind: 'MUSIC', prompt: 'x'.repeat(20_001) }).success,
    ).toBe(false);
    expect(
      generateAudioSchema.safeParse({ ...base, kind: 'MUSIC', prompt: 'x'.repeat(10_000) }).success,
    ).toBe(true);
  });
});
