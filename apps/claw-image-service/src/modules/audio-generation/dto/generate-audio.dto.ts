import { z } from 'zod';

import {
  AUDIO_AUTO_MODEL,
  AUDIO_PROVIDER_AUTO,
  AUDIO_PROVIDER_CONNECTORS,
  AUDIO_PROVIDER_GEMINI,
} from '../../../common/constants';
import {
  AUDIO_FORMATS,
  AUDIO_LANGUAGE_MAX_LENGTH,
  AUDIO_LANGUAGE_PATTERN,
  AUDIO_MUSIC_MAX_CHARACTERS,
  AUDIO_SPEECH_MAX_CHARACTERS,
  AUDIO_SPEED_MAX,
  AUDIO_SPEED_MIN,
  AUDIO_STYLE_CEILING_CHARACTERS,
} from '../constants/audio-generation.constants';

const LYRIA_MARKER = 'lyria';

export const generateAudioSchema = z
  .object({
    userId: z.string().min(1).max(100),
    workspaceId: z.string().max(100).nullish(),
    threadId: z.string().max(100).nullish(),
    messageId: z.string().max(100).nullish(),
    kind: z.enum(['SPEECH', 'MUSIC']),
    provider: z.string().refine((value) => AUDIO_PROVIDER_CONNECTORS.has(value), {
      message: 'Unsupported audio provider',
    }),
    /** Omitted: the default model for the kind and provider. */
    model: z.string().trim().min(1).max(200).nullish(),
    /** The text to speak, or the music brief. */
    /** The schema ceiling; the settings `media.speech.maxLetters` and `media.music.maxLetters` decide the real limit. */
    prompt: z.string().trim().min(1).max(AUDIO_SPEECH_MAX_CHARACTERS),
    voice: z.string().trim().min(1).max(64).nullish(),
    format: z.enum(AUDIO_FORMATS).nullish(),
    /** Speech: a BCP-47 code such as `ar-EG`. Omitted: the vendor detects the language. */
    language: z
      .string()
      .trim()
      .max(AUDIO_LANGUAGE_MAX_LENGTH)
      .regex(AUDIO_LANGUAGE_PATTERN)
      .nullish(),
    /** Speech: 1 is normal; each vendor clamps it to the range it documents. */
    speed: z.number().min(AUDIO_SPEED_MIN).max(AUDIO_SPEED_MAX).nullish(),
    /** Speech: delivery direction. Music: style words. The setting `media.speech|music.styleMaxLetters` bounds it. */
    style: z.string().trim().min(1).max(AUDIO_STYLE_CEILING_CHARACTERS).nullish(),
    /** Music: no vocals. */
    instrumental: z.boolean().nullish(),
  })
  .superRefine((value, ctx) => {
    const isAutoModel = value.model === AUDIO_AUTO_MODEL;
    const isLyria = value.model?.toLowerCase().includes(LYRIA_MARKER) === true;
    if (value.kind === 'MUSIC') {
      // AUDIO_AUTO means "the platform picks": for music that is the seeded music model on Gemini.
      if (value.provider !== AUDIO_PROVIDER_GEMINI && value.provider !== AUDIO_PROVIDER_AUTO) {
        ctx.addIssue({ code: 'custom', path: ['provider'], message: 'Music needs AUDIO_GEMINI' });
      }
      if (value.model !== null && value.model !== undefined && !isLyria && !isAutoModel) {
        ctx.addIssue({ code: 'custom', path: ['model'], message: 'Not a music model' });
      }
      if (value.prompt.length > AUDIO_MUSIC_MAX_CHARACTERS) {
        ctx.addIssue({
          code: 'too_big',
          maximum: AUDIO_MUSIC_MAX_CHARACTERS,
          origin: 'string',
          path: ['prompt'],
        });
      }
    } else if (isLyria) {
      ctx.addIssue({ code: 'custom', path: ['model'], message: 'Not a speech model' });
    }
  });

export type GenerateAudioDto = z.infer<typeof generateAudioSchema>;

/** Body of the internal cancel route: the owner the row must belong to. */
export const cancelAudioSchema = z.object({ userId: z.string().min(1).max(100) });

export type CancelAudioDto = z.infer<typeof cancelAudioSchema>;

/** Query of the internal stored-file route: the owner the row must belong to. */
export const storedAudioFileQuerySchema = z.object({ userId: z.string().min(1).max(100) });

export type StoredAudioFileQueryDto = z.infer<typeof storedAudioFileQuerySchema>;

export const linkAudioAssistantMessageSchema = z.object({
  userId: z.string().min(1).max(100),
  assistantMessageId: z.string().min(1).max(100),
});

export type LinkAudioAssistantMessageDto = z.infer<typeof linkAudioAssistantMessageSchema>;
