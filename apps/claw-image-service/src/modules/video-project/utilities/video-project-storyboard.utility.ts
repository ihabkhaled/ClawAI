import { type MotionSpec, motionSpecSchema } from '@claw/shared-convert';
import { z } from 'zod';

import {
  FILM_SHOT_MAX_SECONDS,
  FILM_SHOT_MIN_SECONDS,
  FORBIDDEN,
  HIDDEN_CODE_POINT_RANGES,
  ID_PATTERN,
  LANGUAGE_MAX_SUBTAGS,
  LANGUAGE_PRIMARY_PATTERN,
  LANGUAGE_SUBTAG_PATTERN,
  LANGUAGE_TAG_MESSAGE,
} from '../constants/video-project-storyboard.constants';
import type { FilmedBoard } from '../types/video-project-plan.types';
import type {
  StoryboardCheck,
  StoryboardCheckContext,
} from '../types/video-project-storyboard.types';

function hasHiddenCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (HIDDEN_CODE_POINT_RANGES.some(([from, to]) => code >= from && code <= to)) return true;
  }
  return false;
}

export function isPlainStoryText(value: string): boolean {
  return !hasHiddenCharacter(value) && !FORBIDDEN.test(value);
}

/** A language tag: a 2 to 3 letter language, then at most three dash-joined subtags of 2 to 8 letters or digits. */
function isLanguageTag(value: string): boolean {
  const [primary = '', ...subtags] = value.split('-');
  return (
    LANGUAGE_PRIMARY_PATTERN.test(primary) &&
    subtags.length <= LANGUAGE_MAX_SUBTAGS &&
    subtags.every((subtag) => LANGUAGE_SUBTAG_PATTERN.test(subtag))
  );
}

function text(max: number): z.ZodString {
  return z.string().min(1).max(max).refine(isPlainStoryText, 'text must be plain');
}

function shortIssue(issue: z.core.$ZodIssue): string {
  return `${issue.path.join('.').slice(0, 60)}: ${issue.message.slice(0, 120)}`.replace(/^: /u, '');
}

function filmedSchema(context: StoryboardCheckContext): z.ZodType<FilmedBoard, unknown> {
  const { director, maxShots } = context.settings;
  const id = z.string().regex(ID_PATTERN);
  const described = z.strictObject({ id, description: text(director.maxShotPromptChars) });
  const shot = z.strictObject({
    id,
    seconds: z.number().int().min(FILM_SHOT_MIN_SECONDS).max(FILM_SHOT_MAX_SECONDS),
    prompt: text(director.maxShotPromptChars),
    characterIds: z.array(id).max(director.maxCharacters).default([]),
    placeId: id.optional(),
    assetIds: z.array(z.string().min(1).max(64)).max(director.maxReferencesPerShot).default([]),
    say: text(director.maxTextChars).optional(),
    keepSound: z.boolean().default(false),
  });
  return z.strictObject({
    version: z.literal(1),
    kind: z.literal('filmed'),
    language: z.string().refine(isLanguageTag, LANGUAGE_TAG_MESSAGE),
    shape: z.enum(['16:9', '9:16', '1:1']),
    characters: z.array(described).max(director.maxCharacters).default([]),
    places: z.array(described).max(director.maxPlaces).default([]),
    shots: z.array(shot).min(1).max(maxShots),
  });
}

function filmedIssues(board: FilmedBoard, context: StoryboardCheckContext): string[] {
  const issues: string[] = [];
  if (board.shape !== context.shape) issues.push('shape differs from the request');
  const shotIds = board.shots.map((shot) => shot.id);
  if (new Set(shotIds).size !== shotIds.length) issues.push('shot ids repeat');
  const people = new Set(board.characters.map((item) => item.id));
  const places = new Set(board.places.map((item) => item.id));
  const known = new Set(context.assetIds);
  let total = 0;
  for (const shot of board.shots) {
    total += shot.seconds;
    if (shot.characterIds.some((item) => !people.has(item))) issues.push('unknown character');
    if (shot.placeId !== undefined && !places.has(shot.placeId)) issues.push('unknown place');
    if (shot.assetIds.some((item) => !known.has(item))) issues.push('unknown picture');
    if (shot.say !== undefined) {
      if (!context.voice) issues.push('say without a voice');
      else if (shot.say.length > context.settings.director.maxSayCharsPerSecond * shot.seconds) {
        issues.push('say is longer than its shot');
      }
    }
  }
  if (total > context.maxSeconds) issues.push(`longer than ${String(context.maxSeconds)} s`);
  return issues;
}

function motionIssues(spec: MotionSpec, context: StoryboardCheckContext): string[] {
  const issues: string[] = [];
  const { director } = context.settings;
  if (spec.shape !== context.shape) issues.push('shape differs from the request');
  if (spec.scenes.length > director.maxScenes) issues.push('too many scenes');
  const total = spec.scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (total > context.maxSeconds) issues.push(`longer than ${String(context.maxSeconds)} s`);
  const known = new Set(context.assetIds);
  for (const scene of spec.scenes) {
    if (scene.assetId !== undefined && !known.has(scene.assetId)) issues.push('unknown file');
    if (scene.say !== undefined && !context.voice) issues.push('say without a voice');
    const shown = [scene.heading, scene.body, ...(scene.items ?? [])];
    if (shown.some((value) => value !== undefined && !isPlainStoryText(value))) {
      issues.push('text must be plain');
    }
    if (scene.say !== undefined && !isPlainStoryText(scene.say)) issues.push('text must be plain');
  }
  // The runner makes the voice and the music itself; a storyboard cannot bring its own.
  if (spec.voiceAssetId !== undefined || spec.musicAssetId !== undefined) {
    issues.push('voice and music files are made by the runner');
  }
  return issues;
}

/** The incoming storyboard is untrusted: strict form, plain text, the admin limits, only the files named. */
export function checkStoryboard(raw: unknown, context: StoryboardCheckContext): StoryboardCheck {
  if (context.look === 'FILMED') {
    const parsed = filmedSchema(context).safeParse(raw);
    if (!parsed.success) return { ok: false, issues: parsed.error.issues.map(shortIssue) };
    const board = parsed.data as FilmedBoard;
    const issues = filmedIssues(board, context);
    return issues.length === 0 ? { ok: true, board } : { ok: false, issues };
  }
  const parsed = motionSpecSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map(shortIssue) };
  const issues = motionIssues(parsed.data, context);
  return issues.length === 0 ? { ok: true, board: parsed.data } : { ok: false, issues };
}
