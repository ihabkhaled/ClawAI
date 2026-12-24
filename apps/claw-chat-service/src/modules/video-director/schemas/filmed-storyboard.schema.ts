import { z } from 'zod';

import {
  FILM_SHOT_MAX_SECONDS,
  FILM_SHOT_MIN_SECONDS,
  STORYBOARD_ID_PATTERN,
  STORYBOARD_VERSION,
} from '../constants/video-director.constants';
import { StoryboardShape } from '../enums/storyboard-shape.enum';
import type { FilmedStoryboard, ParseContext } from '../types/video-director.types';
import { cleanText, hasHiddenCharacter, isPlainText } from '../utilities/clean-text.utility';
import { isLanguageTag } from '../utilities/language-tag.utility';

const PLAIN_MESSAGE = 'no links, paths, tags, code or hidden characters';

/** A model-written text: a hidden character is refused as written, then the rest is cleaned and screened. */
const text = (max: number): z.ZodType<string, string> =>
  z
    .string()
    .max(max * 4)
    .refine((value) => !hasHiddenCharacter(value), PLAIN_MESSAGE)
    .transform(cleanText)
    .pipe(z.string().min(1).max(max).refine(isPlainText, PLAIN_MESSAGE));

const id = z.string().regex(STORYBOARD_ID_PATTERN, 'id: a-z, 0-9, dash, at most 24');

const duplicates = (ids: readonly string[]): string[] =>
  ids.filter((value, index) => ids.indexOf(value) !== index);

export const buildFilmedStoryboardSchema = (
  context: ParseContext,
): z.ZodType<FilmedStoryboard, unknown> => {
  const { limits } = context;
  const pictureIds = new Set(
    context.assets.filter((asset) => asset.kind === 'picture').map((asset) => asset.id),
  );
  const described = z.strictObject({ id, description: text(limits.maxShotPromptChars) });
  const shot = z.strictObject({
    id,
    seconds: z.number().int().min(FILM_SHOT_MIN_SECONDS).max(FILM_SHOT_MAX_SECONDS),
    prompt: text(limits.maxShotPromptChars),
    characterIds: z.array(id).max(limits.maxCharacters).default([]),
    placeId: id.optional(),
    assetIds: z.array(z.string()).max(limits.maxReferencesPerShot).default([]),
    say: text(limits.maxTextChars).optional(),
    keepSound: z.boolean().default(false),
  });
  return z
    .strictObject({
      version: z.literal(STORYBOARD_VERSION),
      kind: z.literal('filmed'),
      language: z.string().refine(isLanguageTag, 'language: a short tag like en or pt-BR'),
      shape: z.enum(StoryboardShape),
      characters: z.array(described).max(limits.maxCharacters).default([]),
      places: z.array(described).max(limits.maxPlaces).default([]),
      shots: z.array(shot).min(1).max(limits.maxShots),
    })
    .superRefine((board, issue) => {
      const fail = (path: (string | number)[], message: string): void => {
        issue.addIssue({ code: 'custom', path, message });
      };
      if (board.shape !== context.shape) fail(['shape'], `shape must be ${context.shape}`);
      const characterIds = board.characters.map((item) => item.id);
      const placeIds = board.places.map((item) => item.id);
      for (const repeated of duplicates(board.shots.map((item) => item.id))) {
        fail(['shots'], `shot id ${repeated} is used twice`);
      }
      for (const repeated of duplicates([...characterIds, ...placeIds])) {
        fail(['characters'], `id ${repeated} is used twice`);
      }
      let total = 0;
      for (const [index, item] of board.shots.entries()) {
        total += item.seconds;
        for (const reference of item.characterIds) {
          if (!characterIds.includes(reference)) {
            fail(['shots', index, 'characterIds'], `unknown character ${reference}`);
          }
        }
        if (item.placeId !== undefined && !placeIds.includes(item.placeId)) {
          fail(['shots', index, 'placeId'], `unknown place ${item.placeId}`);
        }
        for (const asset of item.assetIds) {
          if (!pictureIds.has(asset)) fail(['shots', index, 'assetIds'], 'unknown picture id');
        }
        if (item.say !== undefined) {
          if (!context.voice) fail(['shots', index, 'say'], 'no voice was asked: leave say out');
          else if (item.say.length > limits.maxSayCharsPerSecond * item.seconds) {
            fail(['shots', index, 'say'], 'too many characters for the seconds of this shot');
          }
        }
      }
      if (total > limits.maxTotalSeconds) {
        fail(['shots'], `shots add up to ${total} s, the most is ${limits.maxTotalSeconds} s`);
      }
    }) as unknown as z.ZodType<FilmedStoryboard, unknown>;
};
