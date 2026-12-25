import { z } from 'zod';

import { VideoSceneCount } from '../enums/video-scene-count.enum';

/** The longest prompt image-service accepts; a planner rewrite is cut to fit. */
export const VIDEO_GENERATION_PROMPT_MAX_CHARACTERS = 4_000;

/** The rewrite stays short: providers follow a focused shot description better than an essay. */
export const VIDEO_PLANNED_PROMPT_MAX_CHARACTERS = 1_200;
export const VIDEO_PLANNED_PROMPT_MIN_CHARACTERS = 12;

export const VIDEO_PLANNER_MAX_OUTPUT_TOKENS = 500;
export const VIDEO_PLANNER_HISTORY_MESSAGES = 6;
export const VIDEO_PLANNER_HISTORY_CHARS = 400;
export const VIDEO_PLANNER_EVIDENCE_ITEMS = 5;
export const VIDEO_PLANNER_EVIDENCE_SNIPPET_CHARS = 300;

/** The request mentions the app the user is in, so the planner is given what it is. */
export const VIDEO_ABOUT_THIS_APP_PATTERN =
  /\b(?:claw\s?ai|this\s+(?:app|web\s?app|site|website|platform|product)|our\s+(?:app|product|platform|site))\b/iu;

export const VIDEO_SERVICE_TIMEOUT_MS = 30_000;

// invariant(wire): a project that may still start must be saved this long before we stop waiting for the answer.
export const VIDEO_PROJECT_START_MARGIN_MS = 5_000;

/** The shape of a video when the user names none. */
export const DEFAULT_VIDEO_ASPECT_RATIO = '16:9';

/** The codes image-service answers (HTTP 400) when a length, shape or size is outside what the model makes. */
export const VIDEO_REQUEST_REFUSAL_CODES: readonly string[] = [
  'VIDEO_LENGTH_NOT_SUPPORTED',
  'VIDEO_SHAPE_NOT_SUPPORTED',
  'VIDEO_SIZE_NOT_SUPPORTED',
  'VIDEO_REQUEST_NOT_SUPPORTED',
];

export const VIDEO_PLAN_REFUSAL_TEXT =
  "Video generation isn't included in your current plan. Upgrade to generate videos; everything else keeps working.";

/**
 * Asked with the shot description, so whether one clip is enough is read from the meaning of the request in any
 * language, never from a word list.
 */
export const VIDEO_PLANNER_SCENES_RULE = [
  '"scenes" says how much video is asked. Judge the meaning of the request in whatever language or dialect it is',
  'written, together with any earlier request it changes.',
  '"several": only when more than one scene or shot is asked, a story told over several moments, or a whole text,',
  'answer or document turned into a video.',
  '"one": everything else, however short or detailed: one subject in one place, camera movement included. A length,',
  'size or shape alone never makes it "several".',
].join('\n');

export const VIDEO_PLANNER_SYSTEM_PROMPT = [
  'You write the prompt for an AI video generator (Veo, Grok Imagine Video) from a chat request.',
  'Reply with ONE JSON object and nothing else: {"prompt": string, "scenes": "one" | "several"}.',
  VIDEO_PLANNER_SCENES_RULE,
  '',
  'Write ONE short, concrete, cinematic shot description of at most 900 characters, in English:',
  '- the subject and what it does (one clear action), the setting, the time of day and lighting,',
  '  the camera (angle and movement) and the visual style;',
  '- if the request implies sound, add it ("soft synth music", "waves crashing"); put any spoken',
  '  words in quotes;',
  '- use the background and page facts given below when the request is about a product or app,',
  '  and never invent facts, prices, logos, brand claims or text to appear on screen;',
  '- no real people, no celebrities, nothing violent, sexual or hateful.',
  'A request that is already a good shot description may be returned almost unchanged.',
].join('\n');

/**
 * The image-to-video variant. The image is the first frame and the provider sees
 * it, so the prompt describes ONLY what moves: re-describing the picture risks the
 * clip drifting away from it.
 */
export const VIDEO_IMAGE_PLANNER_SYSTEM_PROMPT = [
  'You write the prompt for an AI video generator (Veo, Grok Imagine Video) that animates an',
  'image the user attached. The image is the first frame and the generator sees it.',
  'Reply with ONE JSON object and nothing else: {"prompt": string, "scenes": "one" | "several"}.',
  VIDEO_PLANNER_SCENES_RULE,
  '',
  'Write a SHORT motion description of at most 300 characters, in English:',
  '- what moves and how (the subject, the wind, the water, the light), and the camera move',
  '  (slow push-in, pan, still), in one or two sentences;',
  '- never describe the image itself, never name its subject or style, never invent new',
  '  objects, people or text to appear;',
  '- if the user gave no motion, choose a gentle natural one that fits a photo;',
  '- add sound only if the user asked for it.',
].join('\n');

export const VIDEO_PLANNED_PROMPT_SCHEMA = z.object({
  prompt: z
    .string()
    .trim()
    .min(VIDEO_PLANNED_PROMPT_MIN_CHARACTERS)
    .max(VIDEO_PLANNED_PROMPT_MAX_CHARACTERS),
  // A missing or odd answer is read as one scene: the clip of exactly the asked seconds.
  scenes: z.enum(VideoSceneCount).optional().catch(undefined),
});
